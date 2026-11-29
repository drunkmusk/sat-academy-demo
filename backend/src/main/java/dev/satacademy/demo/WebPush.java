package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Web Push for phones, tablets and computers whose browser or home-screen app has allowed
 * notifications (iPhone and iPad from iOS 16.4 when the site is added to the Home Screen, Android
 * Chrome and others, desktop browsers).
 *
 * <p>Implements the protocol with the JDK only: VAPID identification (RFC 8292, ES256 JWT) and
 * message encryption (RFC 8291, aes128gcm per RFC 8188), so no extra library has to be downloaded.
 * The server holds one VAPID key pair; the public half is given to browsers when they subscribe.
 * Keep the pair stable: browsers' subscriptions only work with the key they subscribed with. Set
 * APP_VAPID_PUBLIC and APP_VAPID_PRIVATE on hosts whose database is wiped on redeploy; otherwise
 * the pair is generated once and kept in the database.
 */
@Component
public class WebPush {
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Base64.Encoder B64U = Base64.getUrlEncoder().withoutPadding();

  /** Only the push services browsers really use; stops the server being aimed at other hosts. */
  private static final List<String> SERVICES =
      List.of(
          "fcm.googleapis.com",
          "push.apple.com",
          "push.services.mozilla.com",
          "notify.windows.com");

  private final JdbcTemplate db;
  private final ObjectMapper json = new ObjectMapper();
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
  private final String subject;
  private final boolean allowLocal;
  private final String envPublic;
  private final String envPrivate;
  private PrivateKey vapidPrivate;
  private byte[] vapidPublic;

  public WebPush(
      JdbcTemplate db,
      @Value("${app.push.subject:mailto:admin@demo.test}") String subject,
      @Value("${app.push.allow-local-endpoints:false}") boolean allowLocal,
      @Value("${app.vapid.public:}") String envPublic,
      @Value("${app.vapid.private:}") String envPrivate) {
    this.db = db;
    this.subject = subject;
    this.allowLocal = allowLocal;
    this.envPublic = envPublic;
    this.envPrivate = envPrivate;
  }

  /** The public key browsers need to subscribe (base64url, 65-byte uncompressed point). */
  public synchronized String publicKey() {
    ensureKeys();
    return B64U.encodeToString(vapidPublic);
  }

  /** Is this a push-service address we are willing to call? */
  public boolean acceptableEndpoint(String endpoint) {
    try {
      var u = URI.create(endpoint);
      String host = u.getHost() == null ? "" : u.getHost().toLowerCase();
      if (allowLocal && ("localhost".equals(host) || "127.0.0.1".equals(host))) return true;
      if (!"https".equals(u.getScheme()) || endpoint.length() > 800) return false;
      for (String s : SERVICES) if (host.equals(s) || host.endsWith("." + s)) return true;
      return false;
    } catch (Exception e) {
      return false;
    }
  }

  /** Result of one delivery attempt. */
  public record Result(int status, boolean gone) {}

  /**
   * Encrypts {@code payload} for one subscription and posts it to its push service. {@code gone}
   * means the subscription no longer exists (404/410) and should be forgotten.
   */
  public Result send(
      String endpoint, String p256dh, String auth, String payload, int ttlSeconds, String urgency)
      throws Exception {
    ensureKeys();
    byte[] body = encrypt(payload.getBytes(StandardCharsets.UTF_8), unb64(p256dh), unb64(auth));
    var u = URI.create(endpoint);
    String origin = u.getScheme() + "://" + u.getAuthority();
    var req =
        HttpRequest.newBuilder(u)
            .timeout(Duration.ofSeconds(12))
            .header("Content-Encoding", "aes128gcm")
            .header("Content-Type", "application/octet-stream")
            .header("TTL", String.valueOf(ttlSeconds))
            .header("Urgency", urgency)
            .header(
                "Authorization",
                "vapid t=" + vapidJwt(origin) + ", k=" + B64U.encodeToString(vapidPublic))
            .POST(HttpRequest.BodyPublishers.ofByteArray(body))
            .build();
    int code = http.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
    return new Result(code, code == 404 || code == 410);
  }

  // ---------- RFC 8291 message encryption ----------

  /** The body of a push message: header block plus one encrypted record. */
  static byte[] encrypt(byte[] data, byte[] uaPublic, byte[] authSecret) throws Exception {
    var kpg = KeyPairGenerator.getInstance("EC");
    kpg.initialize(new ECGenParameterSpec("secp256r1"));
    KeyPair as = kpg.generateKeyPair();
    byte[] asPublic = uncompressed((ECPublicKey) as.getPublic());
    byte[] salt = new byte[16];
    RANDOM.nextBytes(salt);
    return encryptWith(data, uaPublic, authSecret, as, asPublic, salt);
  }

  /** Same as {@link #encrypt} with the sender key and salt supplied (used by tests). */
  static byte[] encryptWith(
      byte[] data, byte[] uaPublic, byte[] authSecret, KeyPair as, byte[] asPublic, byte[] salt)
      throws Exception {
    var ka = KeyAgreement.getInstance("ECDH");
    ka.init(as.getPrivate());
    ka.doPhase(publicFrom(uaPublic), true);
    byte[] ecdh = ka.generateSecret();
    byte[] prkKey = hmac(authSecret, ecdh);
    byte[] keyInfo = concat("WebPush: info\0".getBytes(StandardCharsets.UTF_8), uaPublic, asPublic);
    byte[] ikm = hmac(prkKey, concat(keyInfo, new byte[] {1}));
    byte[] prk = hmac(salt, ikm);
    byte[] cek =
        java.util.Arrays.copyOf(
            hmac(
                prk,
                concat(
                    "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.UTF_8),
                    new byte[] {1})),
            16);
    byte[] nonce =
        java.util.Arrays.copyOf(
            hmac(
                prk,
                concat(
                    "Content-Encoding: nonce\0".getBytes(StandardCharsets.UTF_8), new byte[] {1})),
            12);
    byte[] padded = concat(data, new byte[] {2}); // 0x02 marks the last (only) record
    var c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
    byte[] ct = c.doFinal(padded);
    return ByteBuffer.allocate(16 + 4 + 1 + asPublic.length + ct.length)
        .put(salt)
        .putInt(4096)
        .put((byte) asPublic.length)
        .put(asPublic)
        .put(ct)
        .array();
  }

  // ---------- VAPID ----------

  private String vapidJwt(String audience) throws Exception {
    long exp = System.currentTimeMillis() / 1000 + 12 * 3600;
    String head =
        B64U.encodeToString("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8));
    String claims =
        B64U.encodeToString(
            json.writeValueAsBytes(Map.of("aud", audience, "exp", exp, "sub", subject)));
    var sig = Signature.getInstance("SHA256withECDSAinP1363Format");
    sig.initSign(vapidPrivate);
    sig.update((head + "." + claims).getBytes(StandardCharsets.US_ASCII));
    return head + "." + claims + "." + B64U.encodeToString(sig.sign());
  }

  private void ensureKeys() {
    if (vapidPrivate != null) return;
    try {
      String pub = envPublic, priv = envPrivate;
      if (pub.isBlank() || priv.isBlank()) {
        var r =
            db.queryForList(
                "select k,v from push_state where k in ('vapid_public','vapid_private')");
        pub = priv = "";
        for (var row : r) {
          if ("vapid_public".equals(row.get("K"))) pub = row.get("V").toString();
          if ("vapid_private".equals(row.get("K"))) priv = row.get("V").toString();
        }
        if (pub.isBlank() || priv.isBlank()) {
          var kpg = KeyPairGenerator.getInstance("EC");
          kpg.initialize(new ECGenParameterSpec("secp256r1"));
          KeyPair kp = kpg.generateKeyPair();
          pub = B64U.encodeToString(uncompressed((ECPublicKey) kp.getPublic()));
          priv = Base64.getEncoder().encodeToString(kp.getPrivate().getEncoded());
          JdbcUpsert.write(db, "push_state(k,v)", "k", "'vapid_public',?", pub);
          JdbcUpsert.write(db, "push_state(k,v)", "k", "'vapid_private',?", priv);
        }
      }
      vapidPrivate =
          KeyFactory.getInstance("EC")
              .generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(priv)));
      vapidPublic = unb64(pub);
    } catch (Exception e) {
      throw new IllegalStateException("Could not prepare the push keys", e);
    }
  }

  // ---------- helpers ----------

  private static byte[] unb64(String s) {
    return Base64.getUrlDecoder().decode(s.replace('+', '-').replace('/', '_').replace("=", ""));
  }

  private static byte[] hmac(byte[] key, byte[] data) throws Exception {
    var m = Mac.getInstance("HmacSHA256");
    m.init(new SecretKeySpec(key, "HmacSHA256"));
    return m.doFinal(data);
  }

  private static byte[] concat(byte[]... parts) {
    int n = 0;
    for (var p : parts) n += p.length;
    var out = new byte[n];
    int o = 0;
    for (var p : parts) {
      System.arraycopy(p, 0, out, o, p.length);
      o += p.length;
    }
    return out;
  }

  static byte[] uncompressed(ECPublicKey k) {
    byte[] out = new byte[65];
    out[0] = 4;
    copyPadded(k.getW().getAffineX().toByteArray(), out, 1);
    copyPadded(k.getW().getAffineY().toByteArray(), out, 33);
    return out;
  }

  private static void copyPadded(byte[] v, byte[] out, int at) {
    int skip = v.length > 32 ? v.length - 32 : 0; // drop a sign byte
    int len = v.length - skip;
    System.arraycopy(v, skip, out, at + 32 - len, len);
  }

  static PublicKey publicFrom(byte[] point) throws Exception {
    if (point.length != 65 || point[0] != 4) throw new IllegalArgumentException("Bad public key");
    var params = AlgorithmParameters.getInstance("EC");
    params.init(new ECGenParameterSpec("secp256r1"));
    var spec = params.getParameterSpec(ECParameterSpec.class);
    var x = new java.math.BigInteger(1, java.util.Arrays.copyOfRange(point, 1, 33));
    var y = new java.math.BigInteger(1, java.util.Arrays.copyOfRange(point, 33, 65));
    return KeyFactory.getInstance("EC")
        .generatePublic(new ECPublicKeySpec(new ECPoint(x, y), spec));
  }
}
