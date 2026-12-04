package dev.satacademy.demo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.RSAPublicKeySpec;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * "Sign in with Google" (OpenID Connect). The browser gets a signed ID token from Google; this
 * class verifies it completely on the server (signature against Google's published keys, issuer,
 * audience = our client id, expiry, one-time nonce, verified email) and then signs in the existing
 * account with that email.
 *
 * <p>Google never creates an account here: the email must already belong to an invited, activated,
 * active user, so only people the school has accepted can get in. Turned off until {@code
 * GOOGLE_CLIENT_ID} is configured.
 */
@RestController
@RequestMapping("/api/auth")
public class GoogleSignIn {
  private static final String CERTS = "https://www.googleapis.com/oauth2/v3/certs";
  private static final long NONCE_LIFETIME_MS = 5 * 60_000;

  private final AuthService auth;
  private final org.springframework.jdbc.core.JdbcTemplate db;
  private final AntiScrape audit;
  private final ObjectMapper json;
  private final String clientId;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  private final SecureRandom random = new SecureRandom();
  private final Map<String, Long> nonces = new ConcurrentHashMap<>();
  private volatile JsonNode keys;
  private volatile long keysFetchedAt;

  public GoogleSignIn(
      AuthService auth,
      org.springframework.jdbc.core.JdbcTemplate db,
      AntiScrape audit,
      ObjectMapper json,
      @Value("${app.google.client-id:}") String clientId) {
    this.auth = auth;
    this.db = db;
    this.audit = audit;
    this.json = json;
    this.clientId = clientId == null ? "" : clientId.trim();
  }

  /**
   * Tells the sign-in page whether to show the Google button, and gives it a one-time nonce to bind
   * the token to this attempt.
   */
  @GetMapping("/config")
  Map<String, Object> config() {
    var out = new LinkedHashMap<String, Object>();
    out.put("googleClientId", clientId);
    if (!clientId.isEmpty()) out.put("nonce", newNonce());
    return out;
  }

  @PostMapping("/google")
  ResponseEntity<Map<String, Object>> signIn(
      @RequestBody Map<String, String> in, jakarta.servlet.http.HttpServletRequest req) {
    if (clientId.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    JsonNode claims;
    try {
      claims = verify(in.getOrDefault("credential", ""));
    } catch (ResponseStatusException e) {
      audit.record(null, "GOOGLE_REJECTED", e.getReason(), req.getRemoteAddr());
      throw e;
    }
    String email = claims.path("email").asText("").toLowerCase();
    var rows = db.queryForList("select id,status,activated from users where lower(email)=?", email);
    if (rows.isEmpty()
        || !"ACTIVE".equals(rows.get(0).get("status"))
        || !Boolean.TRUE.equals(rows.get(0).get("activated"))) {
      audit.record(
          null,
          "GOOGLE_UNKNOWN_EMAIL",
          "no active account for a Google sign-in",
          req.getRemoteAddr());
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "This Google account is not linked to a Sample Prep account. Ask your teacher to invite this email address.");
    }
    var u =
        db.queryForMap(
            "select id,email,name,roles,language,status from users where id=?",
            rows.get(0).get("id"));
    var user = new LinkedHashMap<String, Object>();
    user.put("id", ((Number) u.get("id")).longValue());
    user.put("email", u.get("email"));
    user.put("name", u.get("name"));
    user.put("roles", List.of(u.get("roles").toString().split(",")));
    user.put("language", u.get("language"));
    user.put("status", u.get("status"));
    audit.record(((Number) u.get("id")).longValue(), "GOOGLE_SIGN_IN", "ok", req.getRemoteAddr());
    return auth.startSession(user);
  }

  private String newNonce() {
    long now = System.currentTimeMillis();
    nonces.values().removeIf(t -> now - t > NONCE_LIFETIME_MS);
    byte[] raw = new byte[24];
    random.nextBytes(raw);
    String n = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    nonces.put(n, now);
    return n;
  }

  /** Full verification of a Google ID token; returns its claims or throws 401. */
  private JsonNode verify(String token) {
    try {
      String[] parts = token.split("\\.");
      if (parts.length != 3) throw bad("malformed token");
      var urlDecoder = Base64.getUrlDecoder();
      JsonNode header = json.readTree(urlDecoder.decode(parts[0])),
          claims = json.readTree(urlDecoder.decode(parts[1]));
      if (!"RS256".equals(header.path("alg").asText())) throw bad("unexpected algorithm");
      JsonNode jwk = findKey(header.path("kid").asText());
      if (jwk == null) throw bad("unknown signing key");
      var key =
          KeyFactory.getInstance("RSA")
              .generatePublic(
                  new RSAPublicKeySpec(
                      new BigInteger(1, urlDecoder.decode(jwk.path("n").asText())),
                      new BigInteger(1, urlDecoder.decode(jwk.path("e").asText()))));
      Signature sig = Signature.getInstance("SHA256withRSA");
      sig.initVerify(key);
      sig.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
      if (!sig.verify(urlDecoder.decode(parts[2]))) throw bad("bad signature");
      String iss = claims.path("iss").asText();
      if (!iss.equals("https://accounts.google.com") && !iss.equals("accounts.google.com"))
        throw bad("wrong issuer");
      if (!clientId.equals(claims.path("aud").asText())) throw bad("wrong audience");
      long now = System.currentTimeMillis() / 1000;
      if (claims.path("exp").asLong(0) < now) throw bad("token expired");
      if (!claims.path("email_verified").asBoolean(false)) throw bad("email not verified");
      Long issued = nonces.remove(claims.path("nonce").asText(""));
      if (issued == null || System.currentTimeMillis() - issued > NONCE_LIFETIME_MS)
        throw bad("nonce missing or reused");
      return claims;
    } catch (ResponseStatusException e) {
      throw e;
    } catch (Exception e) {
      throw bad("verification failed");
    }
  }

  private JsonNode findKey(String kid) throws Exception {
    for (int attempt = 0; attempt < 2; attempt++) {
      if (keys == null || System.currentTimeMillis() - keysFetchedAt > 3_600_000 || attempt == 1) {
        var res =
            http.send(
                HttpRequest.newBuilder(URI.create(CERTS)).timeout(Duration.ofSeconds(5)).build(),
                HttpResponse.BodyHandlers.ofString());
        keys = json.readTree(res.body()).path("keys");
        keysFetchedAt = System.currentTimeMillis();
      }
      for (JsonNode k : keys) if (kid.equals(k.path("kid").asText())) return k;
    }
    return null;
  }

  private static ResponseStatusException bad(String why) {
    return new ResponseStatusException(
        HttpStatus.UNAUTHORIZED, "Google sign-in failed (" + why + ").");
  }
}
