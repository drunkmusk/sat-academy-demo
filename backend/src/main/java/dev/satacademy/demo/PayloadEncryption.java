package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

/**
 * Question and exam content never travels as readable JSON.
 *
 * <p>Responses on the content endpoints are sealed with AES-256-GCM using a key that exists only
 * for the signed-in session. The browser fetches that key once with {@code GET
 * /api/auth/payload-key} and opens each response in memory with WebCrypto. In the Network tab of
 * the developer tools (and in any saved HAR file, proxy log or simple scraper) the body is
 * ciphertext.
 *
 * <p>Honest limit: the page itself must show the question to the student, so a person who is
 * allowed to see a question can always capture what is on their own screen. This layer removes the
 * casual copy-from-Network route and turns bulk harvesting into something that needs a real browser
 * session, which {@link AntiScrape} then watches and limits.
 */
@RestControllerAdvice
public class PayloadEncryption implements ResponseBodyAdvice<Object> {
  /** Endpoints whose JSON is sealed. Everything else (profile, lists of names, …) stays plain. */
  private static final Pattern SEALED =
      Pattern.compile("^/api/(tests/.*|qb/questions/\\d+|pt/attempts/.*|pt/tests/\\d+/.*)$");

  public static final String HEADER = "X-Enc";

  private final SessionManager sessions;
  private final ObjectMapper json;
  private final SecureRandom random = new SecureRandom();

  public PayloadEncryption(SessionManager sessions, ObjectMapper json) {
    this.sessions = sessions;
    this.json = json;
  }

  @Override
  public boolean supports(
      MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
    return !byte[].class.equals(returnType.getParameterType());
  }

  @Override
  public Object beforeBodyWrite(
      Object body,
      MethodParameter type,
      MediaType mediaType,
      Class<? extends HttpMessageConverter<?>> converter,
      ServerHttpRequest request,
      ServerHttpResponse response) {
    if (body == null || !(request instanceof ServletServerHttpRequest servlet)) return body;
    HttpServletRequest req = servlet.getServletRequest();
    String path = req.getRequestURI();
    if (!SEALED.matcher(path).matches() || !mediaType.isCompatibleWith(MediaType.APPLICATION_JSON))
      return body;
    var session = sessions.resolve(sessions.tokenFrom(req, req.getHeader("Authorization")));
    if (session.isEmpty()) return body;
    try {
      byte[] iv = new byte[12];
      random.nextBytes(iv);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(
          Cipher.ENCRYPT_MODE,
          new SecretKeySpec(session.get().payloadKey(), "AES"),
          new GCMParameterSpec(128, iv));
      cipher.updateAAD(
          path.getBytes(
              StandardCharsets.UTF_8)); // a response cannot be replayed from a different endpoint
      byte[] sealed = cipher.doFinal(json.writeValueAsBytes(body));
      response.getHeaders().set(HEADER, "1");
      response.getHeaders().set("Cache-Control", "no-store");
      Map<String, Object> envelope = new LinkedHashMap<>();
      envelope.put("iv", Base64.getEncoder().encodeToString(iv));
      envelope.put("ct", Base64.getEncoder().encodeToString(sealed));
      return envelope;
    } catch (Exception e) {
      throw new IllegalStateException("Could not seal the response", e);
    }
  }
}
