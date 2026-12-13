# GBP Review Intelligence Agent

This project analyses customer reviews and identifies what customers like or dislike about a business. It uses sentiment analysis to classify reviews and breaks the feedback down into individual business attributes such as food quality, pricing, cleanliness, delivery, and customer service.

The application has a FastAPI backend and a React dashboard. Review data is stored in SQLite, and the results can be exported to Excel.

## What the application does

- Analyse a customer review individually.
- Classify reviews as Positive, Negative, Mixed, or Neutral.
- Identify business attributes mentioned in a review.
- Show whether the feedback for each attribute is positive or negative.
- Display the text evidence behind each finding.
- Upload multiple reviews using CSV or Excel files.
- View analysed reviews in a dashboard.
- Filter and search through review records.
- View sentiment and attribute-level charts.
- Export the analysis results to an Excel workbook.

The application currently supports restaurant, hotel, retail, and healthcare reviews.

## Tech Stack

**Backend:** Python, FastAPI, SQLite, Pandas  
**Frontend:** React, Vite, Recharts, Lucide React  
**Other:** Pydantic, OpenPyXL, Pytest

## Folder Structure

```text
project-1-review-intelligence/
│
├── app/
│   ├── __init__.py
│   └── main.py
│
├── frontend/
│   ├── public/
│   ├── src/
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.js
│
├── tests/
│   └── test_smoke.py
│
├── .env.example
├── .gitignore
├── requirements.txt
├── sample_reviews.csv
└── README.md
```

## Running the project on Windows

Make sure Python and Node.js are installed.

### 1. Start the backend

Open PowerShell in the project folder and run:

```powershell
python -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Create the environment file:

```powershell
Copy-Item .env.example .env
```

Start the API:

```powershell
python -m uvicorn app.main:app --reload
```

Backend URL: http://127.0.0.1:8000

API documentation: http://127.0.0.1:8000/docs

Keep this terminal running.

### 2. Start the frontend

Open another PowerShell terminal in the project folder:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open the URL shown in the terminal. Normally it is:

http://localhost:5173

If port 5173 is already being used, Vite can be started on another port:

```powershell
npm.cmd run dev -- --port 5174
```

Both the backend and frontend must be running to use the application.

## Testing

To run the backend tests, activate the virtual environment and execute:

```powershell
python -m pytest -v
```

The tests cover the main API endpoints, review analysis, sentiment detection, attribute identification, file uploads, and Excel export.

## Sample Data

A sample file named `sample_reviews.csv` is included in the project.

You can use it to test bulk review analysis.

The required column is `Review Text`.

Other supported columns include:

- review_id
- business_name
- category
- rating

## Excel Export

The application generates an Excel workbook with two sheets:

**Review Summary** – Contains the review ID, business name, category, original review, rating, overall sentiment, confidence score, and summary.

**Attribute-Level Sentiment** – Contains the review ID, business name, identified attribute, sentiment, confidence score, and supporting evidence.

## Analysis Mode

The default mode is `demo`.

In this mode, sentiment and attribute detection use keyword-based rules. The confidence score is a heuristic estimate, not a calibrated probability.

The project also includes optional Ollama integration for local-model-assisted analysis. To use it, configure the following values in `.env`:

```env
APP_MODE=ollama
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
DATABASE_PATH=reviews.db
```

If Ollama is unavailable, the application falls back to rule-based analysis.

## Current Limitations

- The application does not connect to a live Google Business Profile account.
- It does not fetch live Google reviews.
- It does not publish anything to Google.
- Attribute detection depends on configured keywords and may not recognise every expression or context.
- Ollama output has not been evaluated against a labelled test dataset.
- Authentication and role-based access are not included in this prototype.

This project was developed as a functional prototype to demonstrate review analysis, attribute-level sentiment detection, dashboard visualisation, and report generation.