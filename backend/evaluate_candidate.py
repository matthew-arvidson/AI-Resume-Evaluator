from __future__ import annotations

import os
import json
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Literal

import azure.functions as func
import fitz  # PyMuPDF
from azure.data.tables import TableServiceClient
from openai import AzureOpenAI
from pydantic import BaseModel, ValidationError

from data.job_postings import job_postings

logger = logging.getLogger(__name__)

bp = func.Blueprint()

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------

class CandidateEvaluation(BaseModel):
    fit_score: int
    reasoning: str
    status: Literal["proceed", "reject"]


class JobMatch(BaseModel):
    job_title: str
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


def _persist_match(match: JobMatch, filename: str) -> None:
    conn_str = os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "")
    if not conn_str:
        return

    table_name = os.environ.get("AZURE_TABLE_NAME", "CandidateEvaluations")
    service = TableServiceClient.from_connection_string(conn_str)
    table = service.get_table_client(table_name)

    safe_title = match.job_title.replace("/", "-")[:50]
    entity = {
        "PartitionKey": match.status,
        "RowKey": f"{filename}::{safe_title}",
        "fit_score": match.fit_score,
        "reasoning": match.reasoning,
        "status": match.status,
        "job_title": match.job_title,
    }
    table.upsert_entity(entity)


def _evaluate_job(resume_text: str, posting: dict, client: AzureOpenAI) -> JobMatch:
    result = _evaluate_with_llm(resume_text, posting["description"], client)
    return JobMatch(
        job_title=posting["title"],
        fit_score=result.fit_score,
        reasoning=result.reasoning,
        status=result.status,
    )


# ---------------------------------------------------------------------------
# HTTP trigger
# ---------------------------------------------------------------------------

@bp.route(route="EvaluateCandidate", methods=["POST"])
def evaluate_candidate(req: func.HttpRequest) -> func.HttpResponse:
    pdf_file = req.files.get("resume")
    resume_text_direct = req.form.get("resume_text", "").strip()

    if pdf_file is None and not resume_text_direct:
        return func.HttpResponse(
            '{"error": "No resume provided. Send either a \\"resume\\" PDF file or a \\"resume_text\\" form field."}',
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

    candidate_name = req.form.get("candidate_name", "").strip()

    if pdf_file is not None:
        raw_bytes = pdf_file.read()
        try:
            resume_text = _extract_text_from_pdf(raw_bytes)
        except Exception as exc:
            logger.exception("PDF extraction failed")
            return func.HttpResponse(
                json.dumps({"error": f"Failed to extract PDF text: {exc}"}),
                status_code=422,
                mimetype="application/json",
            )
    else:
        resume_text = resume_text_direct

    identifier = candidate_name or getattr(pdf_file, "filename", "unknown") if pdf_file else "unknown"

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

    _persist_evaluation(evaluation, identifier)

    return func.HttpResponse(
        evaluation.model_dump_json(),
        status_code=200,
        mimetype="application/json",
    )


# ---------------------------------------------------------------------------
# GET /api/GetEvaluations — return stored evaluation records with optional filters
# ---------------------------------------------------------------------------

@bp.route(route="GetEvaluations", methods=["GET"])
def get_evaluations(req: func.HttpRequest) -> func.HttpResponse:
    conn_str = os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "")
    if not conn_str:
        return func.HttpResponse(
            '{"error": "Storage not configured."}',
            status_code=503,
            mimetype="application/json",
        )

    status_filter = req.params.get("status", "").strip().lower()
    job_title_filter = req.params.get("job_title", "").strip().lower()

    table_name = os.environ.get("AZURE_TABLE_NAME", "CandidateEvaluations")
    service = TableServiceClient.from_connection_string(conn_str)
    table = service.get_table_client(table_name)

    try:
        if status_filter in ("proceed", "reject"):
            entities = list(table.query_entities(f"PartitionKey eq '{status_filter}'"))
        else:
            entities = list(table.list_entities())
    except Exception as exc:
        logger.exception("Table query failed")
        return func.HttpResponse(
            json.dumps({"error": f"Failed to query evaluations: {exc}"}),
            status_code=502,
            mimetype="application/json",
        )

    results = []
    for e in entities:
        row_key = e.get("RowKey", "")
        # RowKey format: "filename::Job Title" for multi-job evals, or just filename
        if "::" in row_key:
            candidate_name, job_title = row_key.split("::", 1)
        else:
            candidate_name = row_key
            job_title = e.get("job_title", "Custom")

        if job_title_filter and job_title_filter not in job_title.lower():
            continue

        results.append({
            "candidate_name": candidate_name,
            "job_title": job_title,
            "fit_score": e.get("fit_score"),
            "reasoning": e.get("reasoning", ""),
            "status": e.get("PartitionKey"),
        })

    results.sort(key=lambda r: r["fit_score"] or 0, reverse=True)

    return func.HttpResponse(
        json.dumps(results),
        status_code=200,
        mimetype="application/json",
    )


# ---------------------------------------------------------------------------
# GET /api/GetJobPostings — return titles for the UI radio list
# ---------------------------------------------------------------------------

@bp.route(route="GetJobPostings", methods=["GET"])
def get_job_postings(req: func.HttpRequest) -> func.HttpResponse:
    titles = [{"id": i, "title": p["title"]} for i, p in enumerate(job_postings)]
    return func.HttpResponse(
        json.dumps(titles),
        status_code=200,
        mimetype="application/json",
    )


# ---------------------------------------------------------------------------
# POST /api/EvaluateAgainstAll — evaluate a resume against every open posting
# ---------------------------------------------------------------------------

@bp.route(route="EvaluateAgainstAll", methods=["POST"])
def evaluate_against_all(req: func.HttpRequest) -> func.HttpResponse:
    pdf_file = req.files.get("resume")
    resume_text_direct = req.form.get("resume_text", "").strip()

    if pdf_file is None and not resume_text_direct:
        return func.HttpResponse(
            '{"error": "No resume provided. Send either a \\"resume\\" PDF file or a \\"resume_text\\" form field."}',
            status_code=400,
            mimetype="application/json",
        )

    candidate_name = req.form.get("candidate_name", "").strip()

    if pdf_file is not None:
        raw_bytes = pdf_file.read()
        try:
            resume_text = _extract_text_from_pdf(raw_bytes)
        except Exception as exc:
            logger.exception("PDF extraction failed")
            return func.HttpResponse(
                json.dumps({"error": f"Failed to extract PDF text: {exc}"}),
                status_code=422,
                mimetype="application/json",
            )
    else:
        resume_text = resume_text_direct

    identifier = candidate_name or getattr(pdf_file, "filename", "unknown") if pdf_file else "unknown"

    # Optional subset of job IDs to evaluate against (comma-separated integers)
    job_ids_raw = req.form.get("job_ids", "").strip()
    if job_ids_raw:
        try:
            selected_ids = {int(i) for i in job_ids_raw.split(",") if i.strip()}
        except ValueError:
            return func.HttpResponse(
                '{"error": "job_ids must be a comma-separated list of integers."}',
                status_code=400,
                mimetype="application/json",
            )
        selected_postings = [
            p for i, p in enumerate(job_postings) if i in selected_ids
        ]
        if not selected_postings:
            return func.HttpResponse(
                '{"error": "No valid job IDs matched. Check the job_ids values."}',
                status_code=400,
                mimetype="application/json",
            )
    else:
        selected_postings = list(job_postings)

    try:
        client = _build_openai_client()
        matches: list[JobMatch] = []

        with ThreadPoolExecutor(max_workers=len(selected_postings)) as executor:
            futures = {
                executor.submit(_evaluate_job, resume_text, posting, client): posting
                for posting in selected_postings
            }
            for future in as_completed(futures):
                matches.append(future.result())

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

    matches.sort(key=lambda m: m.fit_score, reverse=True)

    for match in matches:
        _persist_match(match, identifier)

    return func.HttpResponse(
        json.dumps([m.model_dump() for m in matches]),
        status_code=200,
        mimetype="application/json",
    )
