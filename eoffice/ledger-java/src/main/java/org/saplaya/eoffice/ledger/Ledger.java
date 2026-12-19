package org.saplaya.eoffice.ledger;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * The e-Office ledger: daily sales, market cost and margin, and the audit chain check.
 * Same contract as backend/src/eoffice/logic.ts (ledgerSummary, verifyChain).
 */
public final class Ledger {
    public static final String GENESIS = "0".repeat(64);

    private Ledger() {}

    static double roundHalfUp(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.floor(value * factor + 0.5) / factor;
    }

    private static double num(Map<String, Object> map, String key) {
        Object value = map.get(key);
        return value == null ? 0 : ((Number) value).doubleValue();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        Object value = map.get(key);
        return value == null ? List.of() : (List<Map<String, Object>>) value;
    }

    private static Map<String, Object> day(TreeMap<String, Map<String, Object>> days, String date) {
        return days.computeIfAbsent(date, d -> {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("date", d);
            for (String key : List.of("orders", "micro_orders", "booked_sales", "delivery_fees", "bought_sales", "market_cost", "gross_profit")) entry.put(key, 0.0);
            entry.put("margin_pct", null);
            return entry;
        });
    }

    private static void add(Map<String, Object> entry, String key, double amount) {
        entry.put(key, ((Number) entry.get(key)).doubleValue() + amount);
    }

    public static Map<String, Object> summary(Map<String, Object> input) {
        TreeMap<String, Map<String, Object>> days = new TreeMap<>();
        for (Map<String, Object> quote : list(input, "quotes")) {
            if ("cancelled".equals(quote.get("status"))) continue;
            Map<String, Object> entry = day(days, (String) quote.get("delivery_date"));
            add(entry, "orders", 1);
            if (Boolean.TRUE.equals(quote.get("has_micro"))) add(entry, "micro_orders", 1);
            add(entry, "booked_sales", num(quote, "subtotal"));
            add(entry, "delivery_fees", num(quote, "delivery_fee"));
        }
        for (Map<String, Object> batch : list(input, "batches")) {
            Map<String, Object> entry = day(days, (String) batch.get("batch_date"));
            add(entry, "bought_sales", num(batch, "bought_sales"));
            add(entry, "market_cost", num(batch, "market_cost"));
        }
        double[] totals = new double[6];
        String[] keys = {"orders", "micro_orders", "booked_sales", "delivery_fees", "bought_sales", "market_cost"};
        List<Object> list = new ArrayList<>();
        for (Map<String, Object> entry : days.values()) {
            double bought = num(entry, "bought_sales");
            double gross = bought - num(entry, "market_cost");
            entry.put("gross_profit", gross);
            entry.put("margin_pct", bought > 0 ? roundHalfUp(gross / bought * 100, 1) : null);
            for (int i = 0; i < keys.length; i++) totals[i] += num(entry, keys[i]);
            list.add(entry);
        }
        Map<String, Object> total = new LinkedHashMap<>();
        for (int i = 0; i < keys.length; i++) total.put(keys[i], totals[i]);
        double gross = totals[4] - totals[5];
        total.put("gross_profit", gross);
        total.put("margin_pct", totals[4] > 0 ? roundHalfUp(gross / totals[4] * 100, 1) : null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", list);
        out.put("totals", total);
        return out;
    }

    static String sha256(String text) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Recomputes every hash. A window that starts mid-chain trusts its first prev_hash. */
    public static Map<String, Object> verify(Map<String, Object> input) {
        List<Map<String, Object>> entries = list(input, "entries");
        String previous = null;
        for (Map<String, Object> entry : entries) {
            String prev = (String) entry.get("prev_hash");
            String reason = null;
            if (previous != null && !previous.equals(prev)) reason = "broken_link";
            else if (!sha256(prev + "|" + entry.get("body")).equals(entry.get("hash"))) reason = "hash_mismatch";
            if (reason != null) return result(false, entries.size(), entry.get("id"), reason);
            previous = (String) entry.get("hash");
        }
        return result(true, entries.size(), null, null);
    }

    private static Map<String, Object> result(boolean ok, int checked, Object badId, String reason) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", ok);
        out.put("checked", checked);
        out.put("first_bad_id", badId);
        out.put("reason", reason);
        return out;
    }
}
