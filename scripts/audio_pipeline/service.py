"""Provider-neutral private direct audio worker adapter.

No external queue provider is required. Cove's canonical backend owns the
durable job leases, budget admission and verified publication.
"""
from __future__ import annotations

import asyncio
import logging

from fastapi import FastAPI, HTTPException

from .worker import RunRequest, execute_pipeline, pipeline_config

logger = logging.getLogger("cove.audio_pipeline")
app = FastAPI(title="Cove private audio pipeline", docs_url=None, redoc_url=None)


@app.get("/health")
def health() -> dict[str, object]:
    try:
        pipeline_config()
    except Exception as error:
        raise HTTPException(
            status_code=503,
            detail={"error": "audio_pipeline_configuration_unavailable"},
        ) from error
    return {
        "ok": True,
        "persistenceBackend": True,
        "queueProducer": False,
        "executionMode": "direct",
    }


@app.post("/run")
async def run_pipeline(request: RunRequest) -> dict[str, object]:
    if request.execution_mode == "queue":
        raise HTTPException(
            status_code=410,
            detail={"error": "legacy_audio_queue_retired"},
        )
    try:
        pipeline_config()
        executed = await asyncio.to_thread(execute_pipeline, request)
    except Exception as error:
        logger.exception("Cove direct audio pipeline execution failed")
        raise HTTPException(
            status_code=503,
            detail={"error": "audio_pipeline_unavailable", "retryable": True},
        ) from error
    return {
        "ok": True,
        "queued": False,
        "kind": request.kind,
        "requestedMaxJobs": request.max_jobs,
        "requestedMinutes": request.minutes,
        "executionMode": "direct",
        "executed": executed,
        "skipped": None if executed else "audio-compute-budget",
    }
