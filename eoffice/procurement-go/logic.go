// Procurement rules for the Saplaya e-Office: the market runner list, the buy-vs-sell price
// matrix with margin guardrails, and the split into packing slips and dispatch queues.
// The contract is shared with the gateway (backend/src/eoffice/logic.ts) and checked by the
// fixtures in ../contracts/fixtures.
package main

import (
	"math"
	"sort"
	"strings"
	"time"
)

func roundHalfUp(value float64, places int) float64 {
	factor := math.Pow(10, float64(places))
	return math.Floor(value*factor+0.5) / factor
}

func clean(value *string) string {
	if value == nil {
		return ""
	}
	return strings.Join(strings.Fields(strings.ToLower(*value)), " ")
}

func itemKey(catalogID *string, name, unit string, grade *string) string {
	if catalogID != nil && *catalogID != "" {
		return "cat:" + *catalogID
	}
	return "off:" + clean(&name) + "|" + clean(&unit) + "|" + clean(grade)
}

// ---------- Consolidation ----------

type RunnerLine struct {
	LineID           string  `json:"line_id"`
	QuoteID          string  `json:"quote_id"`
	QuoteCode        string  `json:"quote_code"`
	CustomerName     string  `json:"customer_name"`
	CreatedAt        string  `json:"created_at"`
	CatalogProductID *string `json:"catalog_product_id"`
	Name             string  `json:"name"`
	Unit             string  `json:"unit"`
	Grade            *string `json:"grade"`
	Category         string  `json:"category"`
	Qty              float64 `json:"qty"`
	LineTotal        int64   `json:"line_total"`
}

type ConsolidateInput struct {
	Date   string            `json:"date"`
	Run    string            `json:"run"`
	Cutoff string            `json:"cutoff"`
	Zones  map[string]string `json:"zones"`
	Lines  []RunnerLine      `json:"lines"`
}

type RunnerItem struct {
	ItemKey          string   `json:"item_key"`
	CatalogProductID *string  `json:"catalog_product_id"`
	Name             string   `json:"name"`
	Unit             string   `json:"unit"`
	Grade            *string  `json:"grade"`
	Category         string   `json:"category"`
	MarketZone       string   `json:"market_zone"`
	TotalQty         float64  `json:"total_qty"`
	SellingValue     int64    `json:"selling_value"`
	Customers        int      `json:"customers"`
	LineIDs          []string `json:"line_ids"`
}

type ConsolidateOutput struct {
	Items        []RunnerItem `json:"items"`
	LateQuoteIDs []string     `json:"late_quote_ids"`
}

// East Africa Time is always UTC+3 (no daylight saving).
var eat = time.FixedZone("EAT", 3*60*60)

func cutoffInstant(date, cutoff string) (time.Time, error) {
	return time.ParseInLocation("2006-01-02 15:04", date+" "+cutoff, eat)
}

func consolidate(in ConsolidateInput) (ConsolidateOutput, error) {
	cutoffAt, err := cutoffInstant(in.Date, in.Cutoff)
	if err != nil {
		return ConsolidateOutput{}, err
	}
	late := map[string]bool{}
	order := []string{}
	items := map[string]*RunnerItem{}
	customers := map[string]map[string]bool{}
	for _, line := range in.Lines {
		if in.Run == "morning" {
			created, err := time.Parse(time.RFC3339Nano, line.CreatedAt)
			if err != nil {
				return ConsolidateOutput{}, err
			}
			if !created.Before(cutoffAt) {
				late[line.QuoteID] = true
				continue
			}
		}
		key := itemKey(line.CatalogProductID, line.Name, line.Unit, line.Grade)
		item, ok := items[key]
		if !ok {
			category := line.Category
			if category == "" {
				category = "Other"
			}
			zone, found := in.Zones[category]
			if !found {
				zone = "General"
			}
			var grade *string
			if line.Grade != nil && strings.TrimSpace(*line.Grade) != "" {
				trimmed := strings.TrimSpace(*line.Grade)
				grade = &trimmed
			}
			item = &RunnerItem{ItemKey: key, CatalogProductID: line.CatalogProductID, Name: strings.TrimSpace(line.Name), Unit: strings.TrimSpace(line.Unit),
				Grade: grade, Category: category, MarketZone: zone, LineIDs: []string{}}
			items[key] = item
			customers[key] = map[string]bool{}
			order = append(order, key)
		}
		item.TotalQty = roundHalfUp(item.TotalQty+line.Qty, 3)
		item.SellingValue += line.LineTotal
		item.LineIDs = append(item.LineIDs, line.LineID)
		customers[key][line.QuoteID] = true
		item.Customers = len(customers[key])
	}
	out := ConsolidateOutput{Items: []RunnerItem{}, LateQuoteIDs: []string{}}
	for _, key := range order {
		item := *items[key]
		sort.Strings(item.LineIDs)
		out.Items = append(out.Items, item)
	}
	sort.SliceStable(out.Items, func(i, j int) bool {
		a, b := out.Items[i], out.Items[j]
		if a.MarketZone != b.MarketZone {
			return a.MarketZone < b.MarketZone
		}
		if a.Category != b.Category {
			return a.Category < b.Category
		}
		if a.Name != b.Name {
			return a.Name < b.Name
		}
		return a.ItemKey < b.ItemKey
	})
	for id := range late {
		out.LateQuoteIDs = append(out.LateQuoteIDs, id)
	}
	sort.Strings(out.LateQuoteIDs)
	return out, nil
}

// ---------- Price matrix and margin guardrails ----------

const thinBand = 5.0

type MatrixItemInput struct {
	ItemKey          string   `json:"item_key"`
	Name             string   `json:"name"`
	TotalQty         float64  `json:"total_qty"`
	SellingValue     int64    `json:"selling_value"`
	BaselineBuyPrice *float64 `json:"baseline_buy_price"`
	ActualBuyPrice   *float64 `json:"actual_buy_price"`
	Approved         bool     `json:"approved"`
}

type MatrixInput struct {
	FloorPct     float64           `json:"floor_pct"`
	DeliveryFees int64             `json:"delivery_fees"`
	Items        []MatrixItemInput `json:"items"`
}

type MatrixItem struct {
	ItemKey       string   `json:"item_key"`
	UnitSell      float64  `json:"unit_sell"`
	BuyPrice      *float64 `json:"buy_price"`
	PriceSource   string   `json:"price_source"`
	Cost          *float64 `json:"cost"`
	Profit        *float64 `json:"profit"`
	MarginPct     *float64 `json:"margin_pct"`
	Status        string   `json:"status"`
	NeedsApproval bool     `json:"needs_approval"`
}

type MatrixTotals struct {
	Sales             int64    `json:"sales"`
	Cost              float64  `json:"cost"`
	GrossProfit       float64  `json:"gross_profit"`
	MarginPct         *float64 `json:"margin_pct"`
	PricedItems       int      `json:"priced_items"`
	UnpricedItems     int      `json:"unpriced_items"`
	NeedsApproval     int      `json:"needs_approval"`
	DeliveryFees      int64    `json:"delivery_fees"`
	TotalWithDelivery int64    `json:"total_with_delivery"`
}

type MatrixOutput struct {
	Items  []MatrixItem `json:"items"`
	Totals MatrixTotals `json:"totals"`
}

func marginStatus(margin *float64, floor float64) string {
	switch {
	case margin == nil:
		return "unpriced"
	case *margin < 0:
		return "loss"
	case *margin < floor:
		return "below_floor"
	case *margin < floor+thinBand:
		return "thin"
	default:
		return "ok"
	}
}

func ptr(value float64) *float64 { return &value }

func priceMatrix(in MatrixInput) MatrixOutput {
	out := MatrixOutput{Items: []MatrixItem{}}
	var cost, pricedSales float64
	for _, item := range in.Items {
		buy := item.ActualBuyPrice
		source := "actual"
		if buy == nil {
			buy = item.BaselineBuyPrice
			source = "baseline"
			if buy == nil {
				source = "none"
			}
		}
		unitSell := 0.0
		if item.TotalQty > 0 {
			unitSell = roundHalfUp(float64(item.SellingValue)/item.TotalQty, 0)
		}
		row := MatrixItem{ItemKey: item.ItemKey, UnitSell: unitSell, BuyPrice: buy, PriceSource: source}
		if buy != nil {
			row.Cost = ptr(roundHalfUp(*buy*item.TotalQty, 0))
			row.Profit = ptr(float64(item.SellingValue) - *row.Cost)
			if item.SellingValue > 0 {
				row.MarginPct = ptr(roundHalfUp(*row.Profit/float64(item.SellingValue)*100, 1))
			}
		}
		row.Status = marginStatus(row.MarginPct, in.FloorPct)
		// Only a real market price can block buying; an estimate only warns.
		row.NeedsApproval = source == "actual" && (row.Status == "below_floor" || row.Status == "loss") && !item.Approved
		out.Totals.Sales += item.SellingValue
		if row.Cost == nil {
			out.Totals.UnpricedItems++
		} else {
			out.Totals.PricedItems++
			cost += *row.Cost
			pricedSales += float64(item.SellingValue)
		}
		if row.NeedsApproval {
			out.Totals.NeedsApproval++
		}
		out.Items = append(out.Items, row)
	}
	out.Totals.Cost = cost
	out.Totals.GrossProfit = pricedSales - cost
	if pricedSales > 0 {
		out.Totals.MarginPct = ptr(roundHalfUp(out.Totals.GrossProfit/pricedSales*100, 1))
	}
	out.Totals.DeliveryFees = in.DeliveryFees
	out.Totals.TotalWithDelivery = out.Totals.Sales + in.DeliveryFees
	return out
}

// ---------- Packing slips and dispatch ----------

type SlipQuote struct {
	ID              string  `json:"id"`
	Code            string  `json:"code"`
	CustomerName    string  `json:"customer_name"`
	CustomerPhone   string  `json:"customer_phone"`
	DeliveryArea    string  `json:"delivery_area"`
	DeliveryAddress *string `json:"delivery_address"`
	DeliveryWindow  string  `json:"delivery_window"`
	DeliveryFee     int64   `json:"delivery_fee"`
}

type SlipLine struct {
	LineID    string  `json:"line_id"`
	QuoteID   string  `json:"quote_id,omitempty"`
	Name      string  `json:"name"`
	Unit      string  `json:"unit"`
	Grade     *string `json:"grade"`
	Qty       float64 `json:"qty"`
	LineTotal int64   `json:"line_total"`
}

type Slip struct {
	SlipQuote
	Items    []SlipLine `json:"items"`
	Subtotal int64      `json:"subtotal"`
	Total    int64      `json:"total"`
}

type DispatchQueue struct {
	DeliveryArea   string   `json:"delivery_area"`
	DeliveryWindow string   `json:"delivery_window"`
	QuoteIDs       []string `json:"quote_ids"`
	Stops          int      `json:"stops"`
	CashToCollect  int64    `json:"cash_to_collect"`
}

type SplitInput struct {
	Quotes []SlipQuote `json:"quotes"`
	Lines  []SlipLine  `json:"lines"`
}

type SplitOutput struct {
	Slips    []Slip          `json:"slips"`
	Dispatch []DispatchQueue `json:"dispatch"`
}

func splitSlips(in SplitInput) SplitOutput {
	byQuote := map[string][]SlipLine{}
	for _, line := range in.Lines {
		quoteID := line.QuoteID
		line.QuoteID = ""
		byQuote[quoteID] = append(byQuote[quoteID], line)
	}
	out := SplitOutput{Slips: []Slip{}, Dispatch: []DispatchQueue{}}
	for _, quote := range in.Quotes {
		lines, ok := byQuote[quote.ID]
		if !ok {
			continue
		}
		sort.SliceStable(lines, func(i, j int) bool {
			if lines[i].Name != lines[j].Name {
				return lines[i].Name < lines[j].Name
			}
			return lines[i].LineID < lines[j].LineID
		})
		var subtotal int64
		for _, line := range lines {
			subtotal += line.LineTotal
		}
		out.Slips = append(out.Slips, Slip{SlipQuote: quote, Items: lines, Subtotal: subtotal, Total: subtotal + quote.DeliveryFee})
	}
	sort.SliceStable(out.Slips, func(i, j int) bool {
		a, b := out.Slips[i], out.Slips[j]
		if a.DeliveryWindow != b.DeliveryWindow {
			return a.DeliveryWindow < b.DeliveryWindow
		}
		if a.DeliveryArea != b.DeliveryArea {
			return a.DeliveryArea < b.DeliveryArea
		}
		return a.Code < b.Code
	})
	index := map[string]int{}
	for _, slip := range out.Slips {
		key := slip.DeliveryWindow + "|" + slip.DeliveryArea
		at, ok := index[key]
		if !ok {
			at = len(out.Dispatch)
			index[key] = at
			out.Dispatch = append(out.Dispatch, DispatchQueue{DeliveryArea: slip.DeliveryArea, DeliveryWindow: slip.DeliveryWindow, QuoteIDs: []string{}})
		}
		queue := &out.Dispatch[at]
		queue.QuoteIDs = append(queue.QuoteIDs, slip.ID)
		queue.Stops++
		queue.CashToCollect += slip.Total
	}
	return out
}
