package org.saplaya.eoffice.ledger;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.function.Function;

/** Saplaya e-Office ledger service: daily margin ledger and audit-chain verification. */
public final class Main {
    private static final int MAX_BODY = 16 * 1024 * 1024;

    private Main() {}

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "8083"));
        String key = System.getenv().getOrDefault("EOFFICE_SERVICE_KEY", "");
        if (key.isEmpty()) System.err.println("EOFFICE_SERVICE_KEY is not set: only run like this on your own computer");
        HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
        server.createContext("/health", exchange -> send(exchange, 200, "{\"status\":\"ok\",\"service\":\"eoffice-ledger\"}"));
        server.createContext("/ledger", exchange -> handle(exchange, key, Ledger::summary));
        server.createContext("/verify", exchange -> handle(exchange, key, Ledger::verify));
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.start();
        System.out.println("e-Office ledger service on :" + port);
    }

    @SuppressWarnings("unchecked")
    private static void handle(HttpExchange exchange, String key, Function<Map<String, Object>, Map<String, Object>> work) throws IOException {
        try (exchange) {
            if (!"POST".equals(exchange.getRequestMethod())) { send(exchange, 405, "{\"error\":\"method not allowed\"}"); return; }
            String given = exchange.getRequestHeaders().getFirst("x-eoffice-key");
            if (!key.isEmpty() && (given == null || !MessageDigest.isEqual(given.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8)))) {
                send(exchange, 403, "{\"error\":\"forbidden\"}");
                return;
            }
            byte[] body;
            try (InputStream in = exchange.getRequestBody()) {
                body = in.readNBytes(MAX_BODY + 1);
            }
            if (body.length > MAX_BODY) { send(exchange, 413, "{\"error\":\"too large\"}"); return; }
            Object input;
            try {
                input = Json.parse(new String(body, StandardCharsets.UTF_8));
            } catch (RuntimeException e) {
                send(exchange, 400, "{\"error\":\"invalid request\"}");
                return;
            }
            if (!(input instanceof Map)) { send(exchange, 400, "{\"error\":\"invalid request\"}"); return; }
            send(exchange, 200, Json.write(work.apply((Map<String, Object>) input)));
        } catch (RuntimeException e) {
            System.err.println("request failed: " + e.getClass().getSimpleName());
            send(exchange, 500, "{\"error\":\"failed\"}");
        }
    }

    private static void send(HttpExchange exchange, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }
}
