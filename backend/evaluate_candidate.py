from __future__ import annotations

import os
import json
import logging
from typing import Literal

import azure.functions as func
import fitz  # PyMuPDF
from azure.data.tables import TableServiceClient
from openai import AzureOpenAI
from pydantic import BaseModel, ValidationError

logger = logging.getLogger(__name__)

bp = func.Blueprint()

# ---------------------------------------------------------------------------
# Pydantic model
# ---------------------------------------------------------------------------

class CandidateEvaluation(BaseModel):
    fit_score: int
    reasoning: str
    status: Literal["proceed", "reject"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _extract_text_from_pdf(pdf_bytes: bytes) -> str:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    return "\n".join(page.get_text() for page in doc)


def _build_openai_client() -> AzureOpenAI:
    return AzureOpenAI(
        azure_endpoint=os.environ["AZURE_OPENAI_ENDPOINT"],
        api_key=os.environ["AZURE_OPENAI_API_KEY"],
        api_version=os.environ["AZURE_OPENAI_API_VERSION"],
    )


def _evaluate_with_llm(resume_text: str, job_description: str, client: AzureOpenAI) -> CandidateEvaluation:
    system_prompt = (
        "You are a strict hiring evaluator. "
        "You will be given a job description and a candidate's resume. "
        "Score how well the candidate fits the role on a scale of 0–100, provide concise reasoning, "
        "and set status to 'proceed' if fit_score >= 70, otherwise 'reject'. "
        "Respond ONLY with valid JSON matching this schema exactly:\n"
        '{"fit_score": <int 0-100>, "reasoning": "<string>", "status": "<proceed|reject>"}'
    )

    user_message = f"JOB DESCRIPTION:\n{job_description}\n\n---\n\nRESUME:\n{resume_text}"

    response = client.chat.completions.create(
        model=os.environ["AZURE_OPENAI_DEPLOYMENT"],
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        temperature=0.2,
    )

    raw = response.choices[0].message.content or "{}"
    return CandidateEvaluation.model_validate_json(raw)


def _persist_evaluation(evaluation: CandidateEvaluation, filename: str) -> None:
    conn_str = os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "")
    if not conn_str:
        logger.warning("AZURE_STORAGE_CONNECTION_STRING not set — skipping persistence.")
        return

    table_name = os.environ.get("AZURE_TABLE_NAME", "CandidateEvaluations")
    service = TableServiceClient.from_connection_string(conn_str)
    table = service.get_table_client(table_name)

    entity = {
        "PartitionKey": evaluation.status,
        "RowKey": filename,
        "fit_score": evaluation.fit_score,
        "reasoning": evaluation.reasoning,
        "status": evaluation.status,
    }
    table.upsert_entity(entity)


# ---------------------------------------------------------------------------
# HTTP trigger
# ---------------------------------------------------------------------------

@bp.route(route="EvaluateCandidate", methods=["POST"])
def evaluate_candidate(req: func.HttpRequest) -> func.HttpResponse:
    pdf_bytes = req.files.get("resume")
    if pdf_bytes is None:
        return func.HttpResponse(
            '{"error": "No resume file provided. Send a multipart/form-data request with field name \\"resume\\"."}',
            status_code=400,
            mimetype="application/json",
        )

    job_description = req.form.get("job_description", "").strip()
    if not job_description:
        return func.HttpResponse(
            '{"error": "No job_description provided. Include it as a form field alongside the resume."}',
            status_code=400,
            mimetype="application/json",
        )

    filename = getattr(pdf_bytes, "filename", "unknown.pdf")
    raw_bytes = pdf_bytes.read()

    try:
        resume_text = _extract_text_from_pdf(raw_bytes)
    except Exception as exc:
        logger.exception("PDF extraction failed")
        return func.HttpResponse(
            json.dumps({"error": f"Failed to extract PDF text: {exc}"}),
            status_code=422,
            mimetype="application/json",
        )

    try:
        client = _build_openai_client()
        evaluation = _evaluate_with_llm(resume_text, job_description, client)
    except ValidationError as exc:
        logger.exception("LLM response did not match schema")
        return func.HttpResponse(
            json.dumps({"error": "LLM returned an unexpected schema.", "detail": exc.errors()}),
            status_code=502,
            mimetype="application/json",
        )
    except Exception as exc:
        logger.exception("OpenAI call failed")
        return func.HttpResponse(
            json.dumps({"error": f"Evaluation failed: {exc}"}),
            status_code=502,
            mimetype="application/json",
        )

    _persist_evaluation(evaluation, filename)

    return func.HttpResponse(
        evaluation.model_dump_json(),
        status_code=200,
        mimetype="application/json",
    )
