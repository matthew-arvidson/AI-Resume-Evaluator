# BIP ATS — AI Resume Evaluator (POC)

A lightweight, serverless applicant tracking tool that evaluates candidate resumes against a curated list of open job postings using Azure OpenAI (GPT-4o). Built as a proof of concept to automate first-pass resume screening — returning a structured fit score, proceed/reject recommendation, and plain-English reasoning for every role evaluated.

---

## Architecture

| Layer | Stack |
|---|---|
| Frontend | React 19 + Vite + TypeScript |
| Backend | Azure Functions v2 (Python) |
| AI | Azure OpenAI — GPT-4o |
| Storage | Azure Table Storage |
| PDF Parsing | PyMuPDF (fitz) |
| Validation | Pydantic v2 |

---

## How It Works

### Evaluate Tab
1. Enter the candidate's name
2. Upload their resume as a PDF or paste the text directly
3. Select which open positions to evaluate against (all selected by default)
4. Submit — the AI scores each role from 0–100, recommends proceed or reject, and explains why
5. Results are displayed as a ranked list and persisted to Azure Table Storage

### Candidates Tab
- View all previously evaluated candidates grouped by name in an accordion layout
- Filter by status (All / Proceed / Reject) and by job title
- Click any job row to open a detail modal with the full fit score and AI reasoning
- Refresh at any time to pull the latest results from storage

---

## Scoring Logic

The evaluation is driven by a strict system prompt that instructs GPT-4o to:

- Score the candidate 0–100 based on how well their resume matches the job description
- Return `"proceed"` if `fit_score >= 70`, otherwise `"reject"`
- Provide concise written reasoning explaining the score

`temperature=0.2` is used to keep scoring consistent and low-variance across repeated evaluations of the same candidate.

---

## Monorepo Structure

```
BIP_ATS_POC/
├── frontend/                        # Vite + React SPA
│   ├── src/
│   │   ├── components/
│   │   │   ├── ResumeUploader.tsx   # Candidate name, resume input, job checkbox selection
│   │   │   ├── ResumeUploader.css
│   │   │   ├── RankedResults.tsx    # Ranked evaluation results list
│   │   │   ├── RankedResults.css
│   │   │   ├── CandidatesList.tsx   # Candidates tab — accordion view with filters + modal
│   │   │   ├── CandidatesList.css
│   │   │   ├── EvaluationResult.tsx # Single evaluation result card
│   │   │   └── EvaluationResult.css
│   │   ├── types/
│   │   │   └── evaluation.ts        # Shared TypeScript types
│   │   ├── App.tsx                  # Tab navigation (Evaluate / Candidates)
│   │   └── main.tsx
│   ├── vite.config.ts               # Proxies /api/* → localhost:7071
│   └── package.json
└── backend/                         # Azure Functions (Python v2)
    ├── function_app.py              # App entry point, registers blueprint
    ├── evaluate_candidate.py        # All HTTP triggers
    ├── data/
    │   └── job_postings.py          # Hardcoded job posting list (title + description)
    ├── host.json
    ├── local.settings.json          # Gitignored — fill in your secrets
    └── requirements.txt
```

---

## Local Development

### Prerequisites

- [Node.js 18+](https://nodejs.org/)
- [Python 3.10+](https://www.python.org/)
- [Azure Functions Core Tools v4](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local)

```bash
npm install -g azure-functions-core-tools@4 --unsafe-perm true
```

### 1 — Configure environment variables

Open `backend/local.settings.json` and fill in your values:

| Key | Description |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | Base URL of your Azure OpenAI resource |
| `AZURE_OPENAI_API_KEY` | API key from Keys and Endpoint in the Azure portal |
| `AZURE_OPENAI_DEPLOYMENT` | Model deployment name (default: `gpt-4o`) |
| `AZURE_OPENAI_API_VERSION` | API version (default: `2025-01-01-preview`) |
| `AZURE_STORAGE_CONNECTION_STRING` | Azure Storage connection string — required for persisting results |
| `AZURE_TABLE_NAME` | Table name for storing evaluations (default: `CandidateEvaluations`) |

> **Note:** The `CandidateEvaluations` table must exist in your storage account before first use. Create it via the Azure Portal under your storage account → Tables.

### 2 — Start the backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
func start
```

Backend runs at `http://localhost:7071`

### 3 — Start the frontend

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`

The Vite dev server proxies `/api/*` → `http://localhost:7071` automatically — no CORS configuration needed.

---

## API Reference

### `POST /api/EvaluateAgainstAll`

Evaluates a resume against a subset (or all) of the open job postings in parallel.

**Content-Type:** `multipart/form-data`

| Field | Type | Required | Description |
|---|---|---|---|
| `resume` | File (PDF) | One of `resume` or `resume_text` | Candidate's resume as a PDF |
| `resume_text` | String | One of `resume` or `resume_text` | Candidate's resume as plain text |
| `candidate_name` | String | Recommended | Used as the storage identifier |
| `job_ids` | String | No | Comma-separated job IDs to evaluate against. Omit to evaluate all. |

**Success Response `200`:** Array of job match results sorted by fit score descending.
```json
[
  {
    "job_title": "Senior UI Developer, AI/Gen AI Applications",
    "fit_score": 92,
    "reasoning": "Strong match across all required skills...",
    "status": "proceed"
  }
]
```

---

### `POST /api/EvaluateCandidate`

Evaluates a resume against a single custom job description.

**Content-Type:** `multipart/form-data`

| Field | Type | Required | Description |
|---|---|---|---|
| `resume` | File (PDF) | One of `resume` or `resume_text` | Candidate's resume as a PDF |
| `resume_text` | String | One of `resume` or `resume_text` | Candidate's resume as plain text |
| `job_description` | String | Yes | Full job description text |
| `candidate_name` | String | Recommended | Used as the storage identifier |

**Success Response `200`:**
```json
{
  "fit_score": 85,
  "reasoning": "The candidate demonstrates strong alignment...",
  "status": "proceed"
}
```

---

### `GET /api/GetJobPostings`

Returns the list of open job postings for display in the UI.

**Success Response `200`:**
```json
[
  { "id": 0, "title": "Execution Focused C++ Developer, Cash Equities" }
]
```

---

### `GET /api/GetEvaluations`

Returns all stored evaluation records from Azure Table Storage.

| Query Param | Type | Description |
|---|---|---|
| `status` | `proceed` \| `reject` | Filter by recommendation status |
| `job_title` | String | Filter by job title (case-insensitive substring match) |

**Success Response `200`:** Array sorted by fit score descending.
```json
[
  {
    "candidate_name": "Jane Smith",
    "job_title": "Senior UI Developer, AI/Gen AI Applications",
    "fit_score": 92,
    "reasoning": "Strong match...",
    "status": "proceed"
  }
]
```

**Error Responses (all endpoints):**

| Code | Cause |
|---|---|
| `400` | Missing required fields |
| `422` | PDF could not be parsed |
| `502` | OpenAI call failed or returned an unexpected schema |
| `503` | Storage not configured (`GetEvaluations` only) |

---

## Roadmap

- [x] Multi-role evaluation — evaluate one resume against all open positions simultaneously
- [x] Azure Table Storage — persist every evaluation for audit trail
- [x] Job library — curated job postings in `data/job_postings.py` with checkbox selection UI
- [x] Resume text input — accept plain text in addition to PDF upload
- [x] Candidates view — accordion list with filters, job rows, and AI reasoning modal
- [ ] Bullhorn REST API export — one-click send of screened candidates to Bullhorn
- [ ] Move job postings to Azure Table Storage — manage JDs via Azure Portal without code changes
- [ ] Move to company Azure — swap keys in `local.settings.json`, deploy with `func azure functionapp publish`
- [ ] Entra ID auth — lock the app to company users only
- [ ] Weighted rubric — define must-haves and disqualifiers explicitly per role
