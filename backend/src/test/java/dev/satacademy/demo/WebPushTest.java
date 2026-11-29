package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

/** The message a browser receives must decrypt with the keys it generated (RFC 8291, aes128gcm). */
class WebPushTest {
  private static byte[] hmac(byte[] k, byte[] d) throws Exception {
    var m = Mac.getInstance("HmacSHA256");
    m.init(new SecretKeySpec(k, "HmacSHA256"));
    return m.doFinal(d);
  }

  private static byte[] cat(byte[]... p) {
    var o = new java.io.ByteArrayOutputStream();
    for (var x : p) o.writeBytes(x);
    return o.toByteArray();
  }

  /** What the browser does with the bytes it receives. */
  private static String receive(byte[] body, java.security.KeyPair ua, byte[] uaPub, byte[] auth)
      throws Exception {
    var b = ByteBuffer.wrap(body);
    byte[] salt = new byte[16];
    b.get(salt);
    assertEquals(4096, b.getInt());
    byte[] asPub = new byte[b.get() & 0xff];
    b.get(asPub);
    byte[] ct = new byte[b.remaining()];
    b.get(ct);
    var ka = KeyAgreement.getInstance("ECDH");
    ka.init(ua.getPrivate());
    ka.doPhase(WebPush.publicFrom(asPub), true);
    byte[] prkKey = hmac(auth, ka.generateSecret());
    byte[] ikm =
        hmac(
            prkKey,
            cat("WebPush: info\0".getBytes(StandardCharsets.UTF_8), uaPub, asPub, new byte[] {1}));
    byte[] prk = hmac(salt, ikm);
    byte[] cek =
        Arrays.copyOf(
            hmac(
                prk,
                cat(
                    "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.UTF_8),
                    new byte[] {1})),
            16);
    byte[] nonce =
        Arrays.copyOf(
            hmac(
                prk,
                cat("Content-Encoding: nonce\0".getBytes(StandardCharsets.UTF_8), new byte[] {1})),
            12);
    var c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
    byte[] plain = c.doFinal(ct);
    assertEquals(2, plain[plain.length - 1], "last record delimiter");
    return new String(plain, 0, plain.length - 1, StandardCharsets.UTF_8);
  }

  @Test
  void browserCanReadWhatWeSend() throws Exception {
    var kpg = KeyPairGenerator.getInstance("EC");
    kpg.initialize(new ECGenParameterSpec("secp256r1"));
    var ua = kpg.generateKeyPair();
    byte[] uaPub = WebPush.uncompressed((ECPublicKey) ua.getPublic());
    assertEquals(65, uaPub.length);
    byte[] auth = new byte[16];
    new java.security.SecureRandom().nextBytes(auth);
    String text = "{\"title\":\"Anna\",\"body\":\"Hello — ողջույն 👋\"}";
    byte[] body = WebPush.encrypt(text.getBytes(StandardCharsets.UTF_8), uaPub, auth);
    assertEquals(text, receive(body, ua, uaPub, auth));
  }

  @Test
  void publicKeyEncodingIsAlways65Bytes() throws Exception {
    var kpg = KeyPairGenerator.getInstance("EC");
    kpg.initialize(new ECGenParameterSpec("secp256r1"));
    for (int i = 0; i < 50; i++)
      assertEquals(
          65, WebPush.uncompressed((ECPublicKey) kpg.generateKeyPair().getPublic()).length);
  }
}
