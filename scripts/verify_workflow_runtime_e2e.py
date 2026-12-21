"""Verify a tenant-scoped UI-authored graph through the local Docker gateway."""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
import uuid
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "ai-runtime"))
from app.workflow_engine import validate_workflow

API = "http://127.0.0.1:8080/api/v1"
WEBHOOK = "http://127.0.0.1:8787/webhooks/generic/linkedin"
WEBHOOK_SECRET = "local-linkedin-sandbox-secret"
TENANT = "dynamic-workflow-demo"
CREATOR = "SantoshKumarRavi"
POLICY_TITLE = "Synthetic product review incentive policy"
POLICY = (
    "Synthetic demo policy: invite only synthetic participants who opted into a research panel. "
    "Clearly disclose incentives before participation. A $10 simulated reward is for honest, substantive "
    "product feedback whether positive or negative. Never require an endorsement or particular rating. "
    "A completion claim should include concrete product use, feature or usability observations, and feedback. "
    "Ask for clarification when a claim is vague. AI review is advisory and a person must approve a reward. "
    "The reward ledger is simulated. Answer reward-status questions from the tenant-scoped ledger. "
    "Schedule one polite follow-up after no reply. Outbound LinkedIn messages are drafts only in this demo."
)


def workflow(name: str = "Synthetic product review outreach", delay: int = 86400):
    def node(node_id, kind, x, y, settings=None):
        return {"id": node_id, "type": kind, "label": node_id.replace("_", " ").title(),
                "settings": settings or {}, "position": {"x": x, "y": y}}
    nodes = [
        node("trigger", "trigger", 30, 35),
        node("outreach", "outreach", 320, 35, {"incentive_amount": 10, "message": "We invite you to share honest product feedback. A $10 simulated reward is available after a verified review. Participation is optional."}),
        node("reply_router", "reply_router", 620, 35),
        node("follow_up", "follow_up", 920, 35, {"delay_seconds": delay, "message": "A quick follow-up on our product research invitation. Participation is optional; reply here if you have questions."}),
        node("policy_rag", "policy_rag", 920, 205),
        node("review_evaluation", "review_evaluation", 620, 205),
        node("decision_router", "decision_router", 320, 205),
        node("clarification", "clarification", 30, 205),
        node("approval_gate", "approval_gate", 920, 405),
        node("approval_wait", "approval_wait", 1220, 405),
        node("simulated_ledger", "simulated_ledger", 920, 575),
        node("acknowledgement", "acknowledgement", 1220, 575),
        node("balance_lookup", "balance_lookup", 320, 405),
        node("status_reply", "status_reply", 30, 405),
    ]
    def edge(source, target, handle="default"):
        return {"source": source, "target": target, "sourceHandle": handle}
    edges = [
        edge("trigger", "outreach"), edge("outreach", "reply_router"),
        edge("reply_router", "policy_rag", "reply"), edge("reply_router", "follow_up", "awaiting_reply"),
        edge("reply_router", "balance_lookup", "status_question"),
        edge("policy_rag", "review_evaluation"), edge("review_evaluation", "decision_router"),
        edge("decision_router", "approval_gate", "eligible"), edge("decision_router", "approval_gate", "manual_review"), edge("decision_router", "clarification", "clarification"),
        edge("decision_router", "balance_lookup", "status_question"),
        edge("approval_gate", "simulated_ledger", "approved"), edge("approval_gate", "approval_wait", "pending"),
        edge("simulated_ledger", "acknowledgement"), edge("balance_lookup", "status_reply"),
    ]
    return {"name": name, "nodes": nodes, "edges": edges}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--wait-followup", action="store_true", help="Wait for and verify the real scheduler's local simulation dispatch.")
    parser.add_argument("--report", type=Path, default=ROOT / ".demo" / "dynamic-workflow-e2e.json")
    args = parser.parse_args()
    report = {"scenario": "synthetic LinkedIn-style outreach", "tenant": TENANT,
              "creator": CREATOR, "externalMessagesSent": False, "externalPaymentsSent": False,
              "steps": []}
    client = httpx.Client(timeout=45, headers={"X-Tenant-Id": TENANT})

    def call(method, path, expected, **kwargs):
        response = client.request(method, f"{API}{path}", **kwargs)
        if response.status_code != expected:
            raise AssertionError(f"{method} {path}: expected {expected}, got {response.status_code}: {response.text[:1200]}")
        return response.json() if response.content else None

    try:
        catalog = call("GET", "/workflows/nodes", 200)
        assert {"trigger", "policy_rag", "review_evaluation", "approval_gate", "simulated_ledger", "follow_up"}.issubset({node["type"] for node in catalog["nodes"]})
        report["steps"].append({"name": "allow-listed workflow operators", "nodeTypes": len(catalog["nodes"]), "result": "passed"})

        indexed = call("POST", "/ai/knowledge/policies", 200, json={"title": POLICY_TITLE, "content": POLICY})
        assert indexed["chunksIndexed"] >= 1
        created = call("POST", "/workflows", 201, json={**workflow(delay=60), "creator_name": CREATOR})
        validate_workflow({**workflow(delay=60), "creator_name": CREATOR})
        assert created["creatorName"] == CREATOR
        report["workflowId"] = created["id"]
        report["creator"] = created["creatorName"]
        report["steps"].append({"name": "persist user-authored LangGraph", "version": created["version"], "nodes": len(created["nodes"]), "edges": len(created["edges"]), "result": "passed"})

        invalid = call("POST", "/workflows", 422, json={"creator_name": CREATOR, **{**workflow(), "edges": [{"source": "trigger", "target": "trigger"}]}})
        assert "detail" in invalid

        campaign = call("POST", f"/workflows/{created['id']}/runs", 201, json={"input": {"event_type": "campaign", "recipients": [{"name": "Synthetic participant A"}, {"name": "Synthetic participant B"}]}})
        run_id = campaign["runId"]
        assert campaign["status"] == "awaiting_reply"
        assert campaign["state"]["outreach"]["status"] == "draft_only"
        assert campaign["state"]["outreach"]["recipients"][-1]["name"] == "Synthetic participant B"
        assert campaign["state"]["follow_up"]["status"] == "scheduled_simulation"
        assert campaign["providerSafety"] == {"outboundMessagesSent": False, "externalPaymentsSent": False}
        report["steps"].append({"name": "campaign with two synthetic recipients", "status": campaign["status"], "draftOnly": True, "scheduledFollowUp": True, "result": "passed"})

        claim = ("I tested the project dashboard by reviewing three mock tasks for about fifteen minutes. I filtered "
                 "the task list to pending items, opened each task, and switched between the summary and detail tabs. "
                 "The pending filter reset every time I changed tabs, so I had to apply it again before comparing "
                 "the tasks. Please keep the selected filter when switching tabs and explain what the completion "
                 "badge means.")
        event_body = {"tenantId": TENANT, "workflowId": created["id"], "runId": run_id,
                      "eventType": "reply", "replyText": claim, "participantId": "synthetic-participant-001", "providerEventId": str(uuid.uuid4())}
        rejected = httpx.post(WEBHOOK, headers={"X-Opsbridge-Webhook-Secret": "invalid-synthetic-secret"}, json=event_body, timeout=15)
        assert rejected.status_code == 401, f"Invalid webhook secret was not rejected: {rejected.status_code}"
        delivered = httpx.post(WEBHOOK, headers={"X-Opsbridge-Webhook-Secret": WEBHOOK_SECRET}, json=event_body, timeout=120)
        assert delivered.status_code == 202, f"Signed synthetic webhook was not accepted: {delivered.status_code} {delivered.text[:1200]}"
        assert delivered.json()["externalMessageSent"] is False and delivered.json()["externalPaymentSent"] is False
        duplicate = httpx.post(WEBHOOK, headers={"X-Opsbridge-Webhook-Secret": WEBHOOK_SECRET}, json=event_body, timeout=15)
        assert duplicate.status_code == 202 and duplicate.json()["status"] == delivered.json()["status"], "Webhook replay did not return its idempotent result."
        reply = call("GET", f"/workflows/{created['id']}/runs/{run_id}", 200)
        retrieved = reply["state"].get("policy_sources", [])
        evaluation = reply["state"].get("review_evaluation", {})
        report["steps"].append({"name": "signed inbound reply routed to tenant policy RAG and AI review", "retrievedSources": [row["title"] for row in retrieved], "evaluation": {key: evaluation.get(key) for key in ("eligible", "manual_review_required", "confidence", "provider", "model", "reason", "providerAttempts")}, "replayIdempotent": True, "result": "passed" if retrieved and evaluation else "failed"})
        if not retrieved:
            raise AssertionError("Synthetic policy RAG returned no source for the reply.")
        approved = None
        if reply["status"] == "awaiting_human":
            assert evaluation.get("eligible") is True or evaluation.get("manual_review_required") is True
            assert reply["state"]["approval"]["status"] == "awaiting_human"
            assert "ledger" not in reply["state"]
            if evaluation.get("manual_review_required"):
                call("POST", f"/workflows/{created['id']}/runs/{run_id}/approve", 422, json={})
            approval_body = {"review_note": "I verified concrete product use and actionable feedback against the tenant policy."} if evaluation.get("manual_review_required") else {}
            approved = call("POST", f"/workflows/{created['id']}/runs/{run_id}/approve", 200, json=approval_body)
            assert approved["state"]["ledger"]["status"] == "simulated_credited"
            assert approved["state"]["ledger"]["amount"] == 10
            assert approved["state"]["ledger"]["externalTransfer"] is False
            expected_basis = "manual_review" if evaluation.get("manual_review_required") else "ai_eligible_human_approval"
            assert approved["state"]["ledger"]["approvalBasis"] == expected_basis
            if evaluation.get("manual_review_required"):
                assert approved["state"]["approval"]["manualReviewNote"] == approval_body["review_note"]
            report["steps"].append({"name": "human approval and reward ledger", "status": "simulated_credited", "amount": 10, "externalTransfer": False, "approvalBasis": expected_basis, "result": "passed"})
        elif reply["status"] == "completed":
            assert not reply["state"].get("ledger")
            report["steps"].append({"name": "AI review clarification/manual path", "status": "completed_without_credit", "provider": evaluation.get("provider"), "result": "safe fallback; no ledger credit"})
        else:
            raise AssertionError(f"Unexpected reply state: {reply['status']}")

        if reply["status"] == "awaiting_human" and "ledger" in approved["state"]:
            status_event = {**event_body, "eventType": "status_question", "replyText": "Was my reward credited?", "providerEventId": str(uuid.uuid4())}
            status_delivery = httpx.post(WEBHOOK, headers={"X-Opsbridge-Webhook-Secret": WEBHOOK_SECRET}, json=status_event, timeout=120)
            assert status_delivery.status_code == 202, f"Signed status webhook failed: {status_delivery.status_code} {status_delivery.text[:1200]}"
            status = call("GET", f"/workflows/{created['id']}/runs/{run_id}", 200)
            assert status["state"]["balance"]["status"] == "simulated_credited"
            assert "no external payment" in status["state"]["status_reply_draft"].lower()
            assert status["state"]["follow_up"]["status"] == "cancelled_after_reply"
            report["steps"].append({"name": "credit status question reads tenant ledger", "ledgerStatus": status["state"]["balance"]["status"], "replyDrafted": True, "result": "passed"})

        vague_campaign = call("POST", f"/workflows/{created['id']}/runs", 201, json={"input": {"event_type": "campaign", "recipients": [{"name": "Synthetic participant requesting clarification"}]}})
        vague_run_id = vague_campaign["runId"]
        vague_event = {**event_body, "runId": vague_run_id, "replyText": "Yes, I reviewed it.", "participantId": "synthetic-participant-002", "providerEventId": str(uuid.uuid4())}
        vague_delivery = httpx.post(WEBHOOK, headers={"X-Opsbridge-Webhook-Secret": WEBHOOK_SECRET}, json=vague_event, timeout=120)
        assert vague_delivery.status_code == 202, f"Signed vague synthetic reply was not accepted: {vague_delivery.status_code} {vague_delivery.text[:1200]}"
        vague = call("GET", f"/workflows/{created['id']}/runs/{vague_run_id}", 200)
        assert not vague["state"].get("ledger"), "A vague claim must never receive credit automatically."
        if evaluation.get("manual_review_required"):
            assert vague["status"] == "awaiting_human" and vague["state"]["review_evaluation"].get("manual_review_required")
            report["steps"].append({"name": "provider outage keeps vague claim pending human review", "status": vague["status"], "ledgerCredit": False, "result": "passed"})
        else:
            assert vague["status"] == "completed"
            assert vague["state"].get("clarification_draft"), "A vague completion claim should draft a clarification question."
            assert vague["state"].get("approval", {}).get("status") != "awaiting_human", "An unverified claim must not reach the reward gate."
            assert any(event.get("route") == "clarification" for event in vague["state"].get("events", []))
            report["steps"].append({"name": "vague claim asks for clarification", "status": vague["status"], "clarificationDrafted": True, "ledgerCredit": False, "result": "passed"})

        other_tenant = httpx.get(f"{API}/workflows/{created['id']}", headers={"X-Tenant-Id": "other-demo-tenant"}, timeout=15)
        assert other_tenant.status_code == 404
        report["steps"].append({"name": "cross-tenant workflow isolation", "otherTenantStatus": other_tenant.status_code, "result": "passed"})

        if args.wait_followup:
            no_reply_campaign = call("POST", f"/workflows/{created['id']}/runs", 201, json={"input": {"event_type": "campaign", "recipients": [{"name": "Synthetic participant who does not reply"}]}})
            reminder_run_id = no_reply_campaign["runId"]
            due = time.monotonic() + 100
            followup_status = None
            while time.monotonic() < due:
                observed = call("GET", f"/workflows/{created['id']}/runs/{reminder_run_id}", 200)
                followup_status = observed["state"].get("follow_up", {}).get("status")
                if followup_status == "simulated_sent":
                    break
                time.sleep(5)
            assert followup_status == "simulated_sent", f"Timed follow-up did not dispatch; last status {followup_status!r}."
            report["steps"].append({"name": "background scheduled follow-up after no reply", "status": followup_status, "externalDelivery": False, "replyingRunCancelled": True, "result": "passed"})

        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        print(f"Report saved: {args.report}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
