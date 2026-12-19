package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"testing"
)

type fixture struct {
	Input  json.RawMessage `json:"input"`
	Output json.RawMessage `json:"output"`
}

func load(t *testing.T, name string) fixture {
	t.Helper()
	raw, err := os.ReadFile("../contracts/fixtures/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

// Compares as plain JSON values, so Go and TypeScript must produce the same document.
func sameJSON(t *testing.T, got any, want json.RawMessage) {
	t.Helper()
	encoded, _ := json.Marshal(got)
	var a, b any
	_ = json.Unmarshal(encoded, &a)
	_ = json.Unmarshal(want, &b)
	if !reflect.DeepEqual(a, b) {
		t.Fatalf("contract mismatch\n got: %s\nwant: %s", encoded, want)
	}
}

func TestConsolidateMatchesContract(t *testing.T) {
	f := load(t, "consolidate")
	var in ConsolidateInput
	if err := json.Unmarshal(f.Input, &in); err != nil {
		t.Fatal(err)
	}
	out, err := consolidate(in)
	if err != nil {
		t.Fatal(err)
	}
	sameJSON(t, out, f.Output)
}

func TestMatrixMatchesContract(t *testing.T) {
	f := load(t, "matrix")
	var in MatrixInput
	if err := json.Unmarshal(f.Input, &in); err != nil {
		t.Fatal(err)
	}
	sameJSON(t, priceMatrix(in), f.Output)
}

func TestSplitMatchesContract(t *testing.T) {
	f := load(t, "split")
	var in SplitInput
	if err := json.Unmarshal(f.Input, &in); err != nil {
		t.Fatal(err)
	}
	sameJSON(t, splitSlips(in), f.Output)
}

func TestServiceNeedsTheKey(t *testing.T) {
	server := httptest.NewServer(newMux("secret"))
	defer server.Close()
	body := bytes.NewBufferString(`{"floor_pct":15,"delivery_fees":0,"items":[]}`)
	response, err := http.Post(server.URL+"/matrix", "application/json", body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 without the key, got %d", response.StatusCode)
	}
	request, _ := http.NewRequest(http.MethodPost, server.URL+"/matrix", bytes.NewBufferString(`{"floor_pct":15,"delivery_fees":0,"items":[]}`))
	request.Header.Set("x-eoffice-key", "secret")
	response, err = http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 with the key, got %d", response.StatusCode)
	}
}

func TestCutoffIsEastAfricaTime(t *testing.T) {
	at, err := cutoffInstant("2026-12-20", "10:00")
	if err != nil {
		t.Fatal(err)
	}
	if got := at.UTC().Format("15:04"); got != "07:00" {
		t.Fatalf("10:00 EAT should be 07:00 UTC, got %s", got)
	}
}
