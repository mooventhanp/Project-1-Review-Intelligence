import os, io, json, sqlite3, re
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import pandas as pd
import requests
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import HTMLResponse, StreamingResponse, JSONResponse
from pydantic import BaseModel

APP_DIR = Path(__file__).resolve().parent
DB = os.getenv("DATABASE_PATH", "reviews.db")
MODE = os.getenv("APP_MODE", "demo").lower()
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")

app = FastAPI(title="GBP Review Intelligence Agent", version="1.0.0")

CATEGORY_ATTRIBUTES = {
    "restaurant": {
        "Food Quality": ["food", "coffee", "tea", "drink", "beverage", "taste", "tasty", "delicious", "stale", "flavour", "meal"],
        "Staff Behaviour": ["staff", "waiter", "waitress", "friendly", "rude", "helpful", "service team"],
        "Cleanliness": ["clean", "dirty", "hygiene", "washroom", "toilet", "neat"],
        "Pricing": ["price", "prices", "expensive", "cheap", "cost", "value", "overpriced"],
        "Waiting Time": ["wait", "waiting", "waiter", "delay", "slow", "quick", "prompt"],
        "Ambience": ["ambience", "atmosphere", "music", "seating", "decor"],
    },
    "hotel": {
        "Room Quality": ["room", "bed", "mattress", "ac", "air conditioning"],
        "Cleanliness": ["clean", "dirty", "hygiene", "washroom"],
        "Staff Behaviour": ["staff", "friendly", "rude", "helpful"],
        "Pricing": ["price", "prices", "expensive", "cost", "value"],
        "Location": ["location", "nearby", "transport", "distance"],
    },
    "retail": {
        "Product Quality": ["product", "quality", "damaged", "defective", "durable"],
        "Product Availability": ["available", "stock", "out of stock", "availability"],
        "Staff Assistance": ["staff", "helpful", "assistance", "rude"],
        "Pricing": ["price", "prices", "expensive", "cheap", "cost", "discount"],
        "Billing": ["billing", "bill", "checkout", "payment"],
    },
    "healthcare": {
        "Doctor Expertise": ["doctor", "physician", "diagnosis", "treatment", "medical advice", "consultation"],
        "Staff Behaviour": ["staff", "nurse", "friendly", "rude", "helpful"],
        "Waiting Time": ["wait", "waiting", "delay", "appointment", "slow"],
        "Cleanliness": ["clean", "dirty", "hygiene"],
        "Billing": ["bill", "billing", "charge", "cost"],
    }
}

def db():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS reviews(
        id INTEGER PRIMARY KEY AUTOINCREMENT, review_id TEXT, business_name TEXT,
        category TEXT, review_text TEXT, rating REAL, overall_sentiment TEXT,
        confidence REAL, summary TEXT, attributes_json TEXT, created_at TEXT)""")
    con.commit()
    return con

POS = {"good","great","excellent","friendly","helpful","quick","clean","delicious","amazing","comfortable","professional","best","polite","tasty","worth","convenient","enjoyed","prompt","clearly","clear","explained","knowledgeable","experienced","thorough"}
NEG = {"bad","poor","terrible","rude","slow","dirty","expensive","overpriced","stale","worst","damaged","delay","unhelpful","disappointed","late","long","cold","uncomfortable"}

def _tokens(text):
    return re.findall(r"[a-zA-Z']+", str(text).lower())

def classify(text):
    words = set(_tokens(text))
    pos, neg = len(words & POS), len(words & NEG)
    if pos and neg:
        return "Mixed", round(min(.95, .65 + .04 * (pos + neg)), 2)
    if pos:
        return "Positive", round(min(.95, .70 + .04 * pos), 2)
    if neg:
        return "Negative", round(min(.95, .70 + .04 * neg), 2)
    return "Neutral", .55

def _sentence_sentiment(sentence):
    words = _tokens(sentence)
    pos = sum(1 for w in words if w in POS)
    neg = sum(1 for w in words if w in NEG)

    # Basic local negation handling: "not good", "not friendly", "never clean".
    lowered = str(sentence).lower()
    for term in list(POS):
        if re.search(r"\b(?:not|never|hardly)\s+" + re.escape(term) + r"\b", lowered):
            pos = max(0, pos - 1)
            neg += 1
    for term in list(NEG):
        if re.search(r"\b(?:not|never)\s+" + re.escape(term) + r"\b", lowered):
            neg = max(0, neg - 1)
            pos += 1

    if pos and neg:
        return "Mixed", pos, neg
    if pos:
        return "Positive", pos, neg
    if neg:
        return "Negative", pos, neg
    return "Neutral", pos, neg

def _attribute_evidence(review, terms):
    """Return short attribute-specific clauses as evidence.

    Contrast words, punctuation and coordinating 'and' separate aspects so
    sentiment about one aspect is less likely to affect another.
    """
    clauses = []
    for sentence in re.split(r"(?<=[.!?;])\s+|\b(?:but|however|although|yet)\b", str(review), flags=re.I):
        # Splitting on 'and' is intentionally simple and works well for common
        # review patterns such as "food was cold and staff were unhelpful".
        clauses.extend(part.strip(" ,") for part in re.split(r"\s+and\s+", sentence, flags=re.I))

    evidence = []
    for clause in clauses:
        clause_lower = clause.lower()
        if any(re.search(r"\b" + re.escape(term.lower()) + r"\b", clause_lower) for term in terms):
            if clause:
                evidence.append(clause)
    return list(dict.fromkeys(evidence))

def analyze(review, category="restaurant", business="Sample Business"):
    if MODE == "ollama":
        try:
            prompt = f"""Analyze this customer review for a {category} business named {business}.
Return concise JSON with keys overall_sentiment, confidence (0-1), summary, attributes (array of objects with name, sentiment, evidence, confidence).
Only include attributes actually mentioned. Evaluate each attribute using only the sentence(s) that mention it. Sentiment values: Positive, Negative, Neutral, Mixed.
Review: {review}"""
            r = requests.post(f"{OLLAMA_URL}/api/generate",
                json={"model": OLLAMA_MODEL, "prompt": prompt, "stream": False, "format": "json"}, timeout=90)
            r.raise_for_status()
            result = json.loads(r.json()["response"])
            if not isinstance(result, dict) or "attributes" not in result:
                raise ValueError("Unexpected Ollama response structure")
            return result
        except Exception:
            pass

    sentiment, confidence = classify(review)
    attrs = CATEGORY_ATTRIBUTES.get(str(category).lower(), CATEGORY_ATTRIBUTES["restaurant"])
    found = []
    for name, terms in attrs.items():
        evidence_sentences = _attribute_evidence(review, terms)
        if not evidence_sentences:
            continue
        sentence_results = [_sentence_sentiment(sentence) for sentence in evidence_sentences]
        positive = sum(1 for item in sentence_results if item[0] == "Positive")
        negative = sum(1 for item in sentence_results if item[0] == "Negative")
        mixed = any(item[0] == "Mixed" for item in sentence_results)
        if mixed or (positive and negative):
            attr_sentiment = "Mixed"
        elif positive:
            attr_sentiment = "Positive"
        elif negative:
            attr_sentiment = "Negative"
        else:
            attr_sentiment = "Neutral"
        evidence = " ".join(evidence_sentences)
        signal_count = sum(item[1] + item[2] for item in sentence_results)
        attr_confidence = .60 if attr_sentiment == "Neutral" else min(.93, .68 + .05 * signal_count)
        found.append({
            "name": name,
            "sentiment": attr_sentiment,
            "evidence": evidence,
            "confidence": round(attr_confidence, 2)
        })
    summary = f"{sentiment} customer experience. {len(found)} business attribute(s) were identified from the review."
    return {"overall_sentiment": sentiment, "confidence": confidence, "summary": summary, "attributes": found}

class ReviewIn(BaseModel):
    review_id: Optional[str] = None
    business_name: str = "Sample Business"
    category: str = "restaurant"
    review_text: str
    rating: Optional[float] = None

def save_review(item, result):
    con = db()
    effective_review_id = (item.review_id or "").strip() or f"REV-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S%f')}"
    con.execute("""INSERT INTO reviews(review_id,business_name,category,review_text,rating,
        overall_sentiment,confidence,summary,attributes_json,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)""",
        (effective_review_id, item.business_name, item.category, item.review_text, item.rating,
         result.get("overall_sentiment", "Neutral"), result.get("confidence", 0),
         result.get("summary", ""), json.dumps(result.get("attributes", [])),
         datetime.now(timezone.utc).isoformat()))
    con.commit()
    con.close()
    return effective_review_id

@app.get("/", response_class=HTMLResponse)
def home():
    return HTMLResponse("""<!doctype html><html><head><title>GBP Review Intelligence</title>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{font:16px Arial;background:#f4f6fb;margin:0;color:#182230}.wrap{max-width:1000px;margin:35px auto;padding:20px}
    .card{background:white;padding:22px;border-radius:14px;box-shadow:0 4px 18px #15223812;margin:14px 0}
    input,textarea,select,button{padding:11px;border:1px solid #ccd3df;border-radius:8px;font:inherit;width:100%;box-sizing:border-box;margin:7px 0}
    button{background:#1e4ed8;color:white;border:0;cursor:pointer;font-weight:bold}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    pre{white-space:pre-wrap;background:#f5f7fa;padding:14px;border-radius:8px}@media(max-width:700px){.grid{grid-template-columns:1fr}}</style></head>
    <body><div class="wrap"><h1>GBP Review Intelligence Agent</h1>
    <p>Analyze customer reviews, identify attribute-level sentiment and export reports.</p>
    <div class="card"><h3>Analyze one review</h3><div class="grid">
    <input id="business" placeholder="Business name" value="Demo Cafe"><select id="category">
    <option>restaurant</option><option>hotel</option><option>retail</option><option>healthcare</option></select></div>
    <textarea id="review" rows="4" placeholder="Enter a customer review">The staff were friendly and helpful. Food was delicious, but the waiting time was slow and prices were expensive.</textarea>
    <button onclick="analyze()">Analyze review</button><pre id="result">Your analysis will appear here.</pre></div>
    <div class="card"><h3>Bulk Excel / CSV upload</h3><p>Expected columns: Review ID, Business Name, Category, Review Text, Rating.</p>
    <input type="file" id="file" accept=".xlsx,.xls,.csv"><button onclick="upload()">Upload and analyze</button><pre id="uploadresult"></pre></div>
    <div class="card"><h3>Reports</h3><button onclick="location.href='/export'">Download Excel report (2 sheets)</button>
    <button onclick="location.href='/api/reviews'">View stored review JSON</button></div></div>
    <script>
    async function analyze(){let r=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({business_name:business.value,category:category.value,review_text:review.value})});result.textContent=JSON.stringify(await r.json(),null,2)}
    async function upload(){let f=file.files[0];if(!f){uploadresult.textContent='Choose a file first';return}let d=new FormData();d.append('file',f);let r=await fetch('/api/upload',{method:'POST',body:d});uploadresult.textContent=JSON.stringify(await r.json(),null,2)}
    </script></body></html>""")

@app.post("/api/analyze")
def api_analyze(item: ReviewIn):
    if not item.review_text.strip(): raise HTTPException(400,"Review text is required")
    result = analyze(item.review_text,item.category,item.business_name)
    effective_review_id = save_review(item, result)
    return {"review_id": effective_review_id, "business_name": item.business_name, "category": item.category,
            "review_text":item.review_text,**result,"mode":MODE}

def normalize_column_name(value):
    """Normalize CSV/XLSX headers so spaces, underscores and hyphens are equivalent."""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", str(value).strip().lower())).strip()

@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):
    name = (file.filename or "").lower()
    if not (name.endswith(".xlsx") or name.endswith(".xls") or name.endswith(".csv")):
        raise HTTPException(400, "Upload an Excel or CSV file")
    raw = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(raw)) if name.endswith(".csv") else pd.read_excel(io.BytesIO(raw))
    except Exception as e:
        raise HTTPException(400, f"Could not read file: {e}")
    if df.empty:
        raise HTTPException(400, "The uploaded file contains no rows")

    cols = {normalize_column_name(c): c for c in df.columns}
    def find_col(*aliases):
        for alias in aliases:
            key = normalize_column_name(alias)
            if key in cols:
                return cols[key]
        return None

    text_col = find_col("review text", "review", "text", "customer review", "review content")
    if text_col is None:
        raise HTTPException(400, "Missing required column: Review Text (accepted: review_text, Review Text, review, text)")
    id_col = find_col("review id", "id")
    business_col = find_col("business name", "business", "location name")
    category_col = find_col("category", "business category", "business type")
    rating_col = find_col("rating", "star rating", "review rating")

    out = []
    for row_number, (_, row) in enumerate(df.iterrows(), start=2):
        raw_review = row[text_col]
        review = str(raw_review).strip() if pd.notna(raw_review) else ""
        if not review:
            continue

        def row_value(column, default):
            if column is None or pd.isna(row[column]):
                return default
            return str(row[column]).strip()

        review_id = row_value(id_col, "")
        business_name = row_value(business_col, "Uploaded Business") or "Uploaded Business"
        category = row_value(category_col, "restaurant").lower() or "restaurant"
        rating_value = row_value(rating_col, "")
        try:
            rating = float(rating_value) if rating_value else None
        except (TypeError, ValueError):
            raise HTTPException(400, f"Invalid rating in CSV row {row_number}: {rating_value}")

        item = ReviewIn(
            review_id=review_id or None,
            business_name=business_name,
            category=category,
            review_text=review,
            rating=rating
        )
        result = analyze(review, item.category, item.business_name)
        effective_review_id = save_review(item, result)
        out.append({
            "review_id": effective_review_id,
            "business_name": item.business_name,
            "category": item.category,
            "rating": item.rating,
            **result
        })
    return {"processed": len(out), "mode": MODE, "results": out}

@app.get("/api/reviews")
def list_reviews():
    con=db(); rows=con.execute("SELECT * FROM reviews ORDER BY id DESC").fetchall(); con.close()
    return [dict(r) for r in rows]

@app.get("/export")
def export():
    con = db()
    rows = con.execute("SELECT * FROM reviews ORDER BY id").fetchall()
    con.close()
    summaries, attributes = [], []
    for r in rows:
        d = dict(r)
        attrs = json.loads(d["attributes_json"] or "[]")
        summaries.append({k: d[k] for k in [
            "review_id", "business_name", "category", "review_text", "rating",
            "overall_sentiment", "confidence", "summary", "created_at"
        ]})
        for attr in attrs:
            attributes.append({
                "Review ID": d["review_id"],
                "Business Name": d["business_name"],
                "Attribute": attr.get("name", ""),
                "Sentiment": attr.get("sentiment", ""),
                "Confidence": attr.get("confidence", ""),
                "Evidence": attr.get("evidence", "")
            })

    output = io.BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        summary_df = pd.DataFrame(summaries, columns=[
            "review_id", "business_name", "category", "review_text", "rating",
            "overall_sentiment", "confidence", "summary", "created_at"
        ])
        attribute_df = pd.DataFrame(attributes, columns=[
            "Review ID", "Business Name", "Attribute", "Sentiment", "Confidence", "Evidence"
        ])
        summary_df.to_excel(writer, index=False, sheet_name="Review Summary")
        attribute_df.to_excel(writer, index=False, sheet_name="Attribute-Level Sentiment")

        from openpyxl.styles import Font, PatternFill, Alignment
        from openpyxl.utils import get_column_letter
        for worksheet in writer.book.worksheets:
            worksheet.freeze_panes = "A2"
            worksheet.auto_filter.ref = worksheet.dimensions
            for cell in worksheet[1]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = PatternFill("solid", fgColor="24476B")
                cell.alignment = Alignment(horizontal="center", vertical="center")
            worksheet.row_dimensions[1].height = 24
            for column_cells in worksheet.columns:
                column_letter = get_column_letter(column_cells[0].column)
                header = str(column_cells[0].value or "")
                max_length = max([len(str(c.value or "")) for c in column_cells[:100]] + [len(header)])
                width = min(max(max_length + 2, 14), 55)
                if header.lower() in {"review_text", "evidence", "summary"}:
                    width = 48
                worksheet.column_dimensions[column_letter].width = width
            for row_cells in worksheet.iter_rows(min_row=2):
                for cell in row_cells:
                    cell.alignment = Alignment(vertical="top", wrap_text=True)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=review_intelligence_report.xlsx"}
    )

@app.get("/health")
def health(): return {"status":"ok","mode":MODE}
