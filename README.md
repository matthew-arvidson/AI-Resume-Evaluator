# BIP ATS — AI Resume Evaluator (POC)

A lightweight, serverless Applicant Tracking System that evaluates PDF resumes against a job description using Azure OpenAI (GPT-4o). Built as a proof of concept to automate the first-pass resume screening process.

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

1. Recruiter drops a PDF resume onto the upload zone
2. Recruiter pastes the job description into the text area
3. The frontend sends both to the `EvaluateCandidate` Azure Function
4. The backend extracts the resume text via PyMuPDF and sends both documents to GPT-4o
5. GPT-4o returns a structured JSON evaluation enforced by a Pydantic schema
6. The result is displayed instantly: a fit score (0–100), proceed/reject status, and written AI reasoning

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
├── frontend/                   # Vite + React SPA
│   ├── src/
│   │   ├── components/
│   │   │   ├── ResumeUploader.tsx     # Drag-and-drop upload + JD textarea
│   │   │   └── EvaluationResult.tsx   # Score / status / reasoning card
│   │   ├── types/
│   │   │   └── evaluation.ts          # Shared CandidateEvaluation type
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── vite.config.ts          # Proxies /api/* → localhost:7071
│   └── package.json
└── backend/                    # Azure Functions (Python v2)
    ├── function_app.py          # App entry point, registers blueprint
    ├── evaluate_candidate.py    # EvaluateCandidate HTTP trigger
    ├── host.json
    ├── local.settings.json      # Gitignored — fill in your secrets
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

Open `backend/local.settings.json` and fill in your Azure OpenAI values:

| Key | Description |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | Base URL of your Azure OpenAI resource (e.g. `https://your-resource.cognitiveservices.azure.com/`) |
| `AZURE_OPENAI_API_KEY` | API key from Keys and Endpoint in the Azure portal |
| `AZURE_OPENAI_DEPLOYMENT` | Model deployment name (default: `gpt-4o`) |
| `AZURE_OPENAI_API_VERSION` | API version (default: `2025-01-01-preview`) |
| `AZURE_STORAGE_CONNECTION_STRING` | Optional — Azure Storage connection string for persisting results |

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

### `POST /api/EvaluateCandidate`

**Content-Type:** `multipart/form-data`

| Field | Type | Required | Description |
|---|---|---|---|
| `resume` | File (PDF) | Yes | Candidate's resume |
| `job_description` | String | Yes | Full job description text |

**Success Response `200`:**
```json
{
  "fit_score": 85,
  "reasoning": "The candidate demonstrates strong alignment with the role requirements...",
  "status": "proceed"
}
```

**Error Responses:**

| Code | Cause |
|---|---|
| `400` | Missing `resume` or `job_description` field |
| `422` | PDF could not be parsed |
| `502` | OpenAI call failed or returned an unexpected schema |

---

## Roadmap

- [ ] Move to company Azure — swap keys in `local.settings.json`, deploy with `func azure functionapp publish`
- [ ] Azure Table Storage — persist every evaluation for audit trail (code already written, needs connection string)
- [ ] Job library — store JDs in a table, recruiter picks from a dropdown instead of pasting
- [ ] LinkedIn JD fetch — paste a LinkedIn URL, backend pre-fills the job description automatically
- [ ] Entra ID auth — lock the app to company users only
- [ ] Weighted rubric — define must-haves and disqualifiers explicitly per role
- [ ] Chrome extension integration — embed evaluation directly into the recruiting workflow
