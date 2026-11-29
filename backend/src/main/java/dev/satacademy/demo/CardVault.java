package dev.satacademy.demo;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Encrypts the teachers' payment card numbers before they are stored (AES-256-GCM). Set the secret
 * with the APP_CARD_KEY environment variable (any long random text). Without it a temporary key is
 * made at start-up, which is fine for the in-memory demo database but means stored cards cannot be
 * read after a restart on a persistent database.
 */
@Component
public class CardVault {
  private static final Logger log = LoggerFactory.getLogger(CardVault.class);
  private static final String PREFIX = "enc1:";
  private final SecretKeySpec key;
  private final SecureRandom rnd = new SecureRandom();

  public CardVault(@Value("${app.card-key:}") String secret) {
    byte[] k = new byte[32];
    try {
      if (secret == null || secret.isBlank()) {
        rnd.nextBytes(k);
        log.warn(
            "APP_CARD_KEY is not set: using a temporary key for card numbers. Set it before storing real cards.");
      } else
        k = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    key = new SecretKeySpec(k, "AES");
  }

  public String encrypt(String plain) {
    if (plain == null || plain.isEmpty()) return plain;
    try {
      byte[] iv = new byte[12];
      rnd.nextBytes(iv);
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
      byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
      byte[] all = new byte[iv.length + ct.length];
      System.arraycopy(iv, 0, all, 0, iv.length);
      System.arraycopy(ct, 0, all, iv.length, ct.length);
      return PREFIX + Base64.getEncoder().encodeToString(all);
    } catch (Exception e) {
      throw new IllegalStateException("Could not protect the card number");
    }
  }

  /**
   * Returns the card number; values stored before encryption existed (no prefix) are returned as
   * they are.
   */
  public String decrypt(String stored) {
    if (stored == null || !stored.startsWith(PREFIX)) return stored;
    try {
      byte[] all = Base64.getDecoder().decode(stored.substring(PREFIX.length()));
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, 12));
      return new String(c.doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return "";
    }
  }
}
