"""AI Smart Intake for the Saplaya e-Office.

Reads a pasted order, SMS shorthand or a photo of a handwritten list and returns a draft that
matches the shared contract (eoffice/contracts/intake.fields.json). The model only extracts:
prices, catalog matching and checks stay in the gateway, and a person confirms every field.
"""
from __future__ import annotations

from typing import Literal, Optional

import anthropic
from pydantic import BaseModel, ConfigDict, Field

PROMPT_VERSION = "eoffice-intake-2"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Customer(Strict):
    name: Optional[str]
    phone: Optional[str]
    area: Optional[str]
    address: Optional[str]


class Delivery(Strict):
    date: Optional[str] = Field(description="YYYY-MM-DD, or null if not stated")
    window: Optional[Literal["morning", "evening"]]


class Item(Strict):
    raw: str = Field(description="The words exactly as written for this item")
    name: str = Field(description="Plain English product name, whatever language the order is in")
    qty: Optional[float]
    unit: Optional[str] = Field(description="kg, g, l, piece, bunch, bag, tray, pack, or null")
    grade: Optional[str]
    budget_tzs: Optional[float] = Field(description='Money amount asked for instead of a quantity, e.g. "sukuma ya 500"')
    notes: Optional[str]


class Ambiguity(Strict):
    field: str
    question: str


class Extraction(Strict):
    customer: Customer
    delivery: Delivery
    items: list[Item]
    notes: Optional[str]
    language: Optional[str] = Field(description='ISO 639-1 code of the language the customer wrote in, e.g. "sw", "en", "fr", "ar", "zh"; null if unclear')
    ambiguities: list[Ambiguity]


def system_prompt(today: str) -> str:
    """Kept word for word in step with intakeSystemPrompt() in backend/src/eoffice/intake.ts."""
    return "\n".join([
        "You read customer orders for Saplaya, a fresh produce and groceries delivery company in Tanzania.",
        "Orders can be written in any language or a mix of languages, in any script, as messages, shorthand or photos of handwritten lists.",
        "Set language to the ISO 639-1 code of the main language the customer wrote in.",
        "Extract what the customer asked for. Do not invent anything: when a value is not in the order, use null.",
        f"Today is {today} (East Africa Time). Turn relative days in any language (for example \"kesho\", \"tomorrow\", \"demain\") into a date.",
        "Delivery window is morning or evening (for example \"asubuhi\" is morning and \"jioni\" is evening).",
        "Give every item a plain English name whatever the language of the order (for example \"nyanya\" becomes \"Tomatoes\", \"sukuma\" becomes \"Sukuma wiki\", \"unga wa sembe\" becomes \"Sembe maize flour\", \"dagaa\" becomes \"Dried sardines\").",
        "Write units as kg, g, l, piece, bunch, bag, tray or pack, translating local units (for example \"kilo\" is kg, \"fungu\" is bunch, \"debe\" is bag, \"trei\" is tray).",
        "When the customer gives a money amount instead of a quantity (for example \"sukuma ya 500\" or \"500 shillings of greens\"), put it in budget_tzs and leave qty null.",
        "Phone numbers stay exactly as written.",
        "Add an ambiguity for anything a person must check: unreadable handwriting, a missing quantity or unit, an unclear product, or a missing name, phone, area or delivery day. Write each question in short plain English.",
    ])


IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}


class IntakeError(Exception):
    """The order could not be read; the caller should ask for manual entry."""


def extract(client: anthropic.Anthropic, model: str, *, today: str, text: str | None = None, image: dict | None = None) -> Extraction:
    content: list[dict] = []
    if image:
        if image.get("media_type") not in IMAGE_TYPES or not isinstance(image.get("data"), str):
            raise IntakeError("Unsupported photo type.")
        content.append({"type": "image", "source": {"type": "base64", "media_type": image["media_type"], "data": image["data"]}})
    content.append({"type": "text", "text": f"Order:\n{text.strip()}" if text and text.strip() else "Read the order in this photo."})
    response = client.messages.parse(
        model=model,
        max_tokens=4000,
        system=system_prompt(today),
        messages=[{"role": "user", "content": content}],
        output_config={"effort": "low"},
        output_format=Extraction,
    )
    if response.stop_reason == "refusal":
        raise IntakeError("The order could not be read. Enter it by hand.")
    if response.parsed_output is None:
        raise IntakeError("The reader returned an incomplete answer.")
    return response.parsed_output
