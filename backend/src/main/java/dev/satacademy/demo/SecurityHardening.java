package dev.satacademy.demo;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.format.DateTimeParseException;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.stereotype.Component;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Browser security headers on every response, and no internal details (SQL, class names) in server
 * errors.
 */
@Component
@org.springframework.core.annotation.Order(org.springframework.core.Ordered.HIGHEST_PRECEDENCE)
public class SecurityHardening extends OncePerRequestFilter {
  @Override
  protected void doFilterInternal(
      HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"); // the API serves data,
    // never pages
    res.setHeader(
        "Strict-Transport-Security",
        "max-age=63072000; includeSubDomains"); // ignored over plain http, enforced once the site
    // is on https
    if (req.getRequestURI().startsWith("/api/"))
      res.setHeader(
          "Cache-Control", "no-store"); // nothing private stays in a shared or browser cache
    chain.doFilter(req, res);
  }

  /**
   * Turns every failure into a small JSON message. Details go to the server log, never to the
   * client.
   */
  @RestControllerAdvice
  static class Errors {
    private static final Logger log = LoggerFactory.getLogger(Errors.class);

    /** Errors we raise on purpose (wrong password, not allowed, …) keep their friendly message. */
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, Object>> deliberate(ResponseStatusException e) {
      return ResponseEntity.status(e.getStatusCode())
          .body(
              Map.of(
                  "status",
                  e.getStatusCode().value(),
                  "message",
                  e.getReason() == null ? "Request failed" : e.getReason()));
    }

    /** Malformed input from the client. */
    @ExceptionHandler({
      HttpMessageNotReadableException.class,
      IllegalArgumentException.class,
      DateTimeParseException.class,
      MethodArgumentTypeMismatchException.class,
      ServletRequestBindingException.class
    })
    ResponseEntity<Map<String, Object>> badInput(Exception e) {
      return ResponseEntity.badRequest()
          .body(
              Map.of(
                  "status",
                  400,
                  "error",
                  "Bad Request",
                  "message",
                  "The request was not understood."));
    }

    /** Unknown address or wrong method: the honest status code, not a server error. */
    @ExceptionHandler({NoResourceFoundException.class, NoHandlerFoundException.class})
    ResponseEntity<Map<String, Object>> notFound(Exception e) {
      return ResponseEntity.status(HttpStatus.NOT_FOUND)
          .body(Map.of("status", 404, "message", "Not found"));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<Map<String, Object>> wrongMethod(Exception e) {
      return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
          .body(Map.of("status", 405, "message", "Method not allowed"));
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<Map<String, Object>> wrongType(Exception e) {
      return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
          .body(Map.of("status", 415, "message", "Unsupported content type"));
    }

    /**
     * The reader closed the page or skipped ahead while a book or video was still streaming.
     * Nothing is wrong, and there is no one left to send an error to, so this is not logged as a
     * failure.
     */
    @ExceptionHandler(AsyncRequestNotUsableException.class)
    void clientLeft(AsyncRequestNotUsableException e) {
      log.debug("Client disconnected while streaming");
    }

    /** Anything unexpected: logged in full on the server, opaque to the caller. */
    @ExceptionHandler(Exception.class)
    ResponseEntity<Map<String, Object>> internal(Exception e) {
      var event =
          log.atError()
              .addKeyValue("event", "api_exception")
              .addKeyValue("exception", e.getClass().getSimpleName());
      for (Throwable cause = e; cause != null; cause = cause.getCause()) {
        if (cause instanceof java.sql.SQLException sql) {
          event.addKeyValue("sql_state", sql.getSQLState());
          break;
        }
        if (cause == cause.getCause()) break;
      }
      event.log("Request failed");
      log.debug("Diagnostic exception", e);
      return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
          .body(
              Map.of(
                  "status",
                  500,
                  "error",
                  "Internal Server Error",
                  "message",
                  "Something went wrong on our side. Please try again."));
    }
  }
}
