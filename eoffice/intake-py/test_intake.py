"""Contract tests: the Python reader must ask for exactly what the gateway expects. No network."""
import json
import pathlib
import unittest
from types import SimpleNamespace

from intake import Extraction, IntakeError, extract, system_prompt

CONTRACTS = pathlib.Path(__file__).resolve().parent.parent / "contracts"


def flatten(schema: dict, defs: dict, path: str = "", out: list | None = None) -> list:
    """Same flattening as flatten() in eoffice/contracts/make-fixtures.ts."""
    out = [] if out is None else out
    if "$ref" in schema:
        schema = defs[schema["$ref"].split("/")[-1]]
    types = set()
    for option in schema.get("anyOf", [schema]):
        if "$ref" in option:
            option = defs[option["$ref"].split("/")[-1]]
        if "enum" in option:
            types.add("enum(" + ",".join(sorted(option["enum"])) + ")")
        elif option.get("type") == "object":
            types.add("object")
            for key, value in option.get("properties", {}).items():
                flatten(value, defs, f"{path}.{key}", out)
        elif option.get("type") == "array":
            types.add("array")
            flatten(option["items"], defs, f"{path}[]", out)
        else:
            kinds = option["type"] if isinstance(option["type"], list) else [option["type"]]
            types.update("number" if kind == "integer" else kind for kind in kinds)
    out.append(f"{path or '$'}: " + "|".join(sorted(types)))
    return sorted(out)


class FakeMessages:
    def __init__(self, parsed, stop_reason="end_turn"):
        self.parsed, self.stop_reason, self.calls = parsed, stop_reason, []

    def parse(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(parsed_output=self.parsed, stop_reason=self.stop_reason)


class IntakeContract(unittest.TestCase):
    def test_fields_match_the_gateway(self):
        schema = Extraction.model_json_schema()
        expected = json.loads((CONTRACTS / "intake.fields.json").read_text(encoding="utf-8"))
        self.assertEqual(flatten(schema, schema.get("$defs", {})), expected)

    def test_prompt_matches_the_gateway(self):
        expected = (CONTRACTS / "intake-prompt.txt").read_text(encoding="utf-8").rstrip("\n")
        self.assertEqual(system_prompt("{today}"), expected)

    def test_extract_sends_photo_then_text_and_low_effort(self):
        empty = Extraction(customer={"name": None, "phone": None, "area": None, "address": None},
                           delivery={"date": None, "window": None}, items=[], notes=None, language=None, ambiguities=[])
        messages = FakeMessages(empty)
        client = SimpleNamespace(messages=messages)
        extract(client, "claude-opus-5-5", today="2026-12-20", text="nyanya kilo 2", image={"media_type": "image/png", "data": "AAAA"})
        call = messages.calls[0]
        self.assertEqual(call["output_format"], Extraction)
        self.assertEqual(call["output_config"], {"effort": "low"})
        content = call["messages"][0]["content"]
        self.assertEqual([block["type"] for block in content], ["image", "text"])
        self.assertIn("2026-12-20", call["system"])

    def test_refusal_and_bad_photo_raise(self):
        client = SimpleNamespace(messages=FakeMessages(None, stop_reason="refusal"))
        with self.assertRaises(IntakeError):
            extract(client, "m", today="2026-12-20", text="x")
        with self.assertRaises(IntakeError):
            extract(client, "m", today="2026-12-20", image={"media_type": "application/pdf", "data": "x"})


if __name__ == "__main__":
    unittest.main()
