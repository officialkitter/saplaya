package org.saplaya.eoffice.ledger;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Checks the Java service against the shared contract fixtures. Exits non-zero on failure. */
public final class LedgerTest {
    private LedgerTest() {}

    @SuppressWarnings("unchecked")
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args.length > 0 ? args[0] : "../contracts/fixtures");
        int failures = 0;
        for (String name : List.of("ledger", "verify", "verify-tampered")) {
            Map<String, Object> fixture = (Map<String, Object>) Json.parse(Files.readString(dir.resolve(name + ".json")));
            Map<String, Object> input = (Map<String, Object>) fixture.get("input");
            Object got = name.equals("ledger") ? Ledger.summary(input) : Ledger.verify(input);
            // Compare as JSON documents (numbers normalised), the same way the Go tests do.
            Object a = Json.parse(Json.write(got));
            Object b = Json.parse(Json.write(fixture.get("output")));
            if (Objects.equals(a, b)) {
                System.out.println("ok   " + name);
            } else {
                failures++;
                System.out.println("FAIL " + name + "\n got: " + Json.write(got) + "\nwant: " + Json.write(fixture.get("output")));
            }
        }
        if (failures > 0) System.exit(1);
    }
}
