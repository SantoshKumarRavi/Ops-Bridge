import asyncio
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.workflow_engine import WorkflowValidationError, run_workflow, validate_workflow


def graph():
    def node(node_id, kind, settings=None):
        return {"id": node_id, "type": kind, "label": node_id, "settings": settings or {}, "position": {"x": 0, "y": 0}}
    return {
        "name": "Review outreach",
        "nodes": [
            node("trigger", "trigger"), node("outreach", "outreach"), node("router", "reply_router"),
            node("followup", "follow_up", {"delay_seconds": 60}), node("rag", "policy_rag"),
            node("evaluate", "review_evaluation"), node("decision", "decision_router"),
            node("clarify", "clarification"), node("approval", "approval_gate"),
            node("wait", "approval_wait"), node("ledger", "simulated_ledger"),
            node("ack", "acknowledgement"), node("balance", "balance_lookup"), node("status", "status_reply"),
        ],
        "edges": [
            {"source": "trigger", "target": "outreach"}, {"source": "outreach", "target": "router"},
            {"source": "router", "target": "rag", "sourceHandle": "reply"}, {"source": "router", "target": "followup", "sourceHandle": "awaiting_reply"},
            {"source": "router", "target": "balance", "sourceHandle": "status_question"},
            {"source": "rag", "target": "evaluate"}, {"source": "evaluate", "target": "decision"},
            {"source": "decision", "target": "approval", "sourceHandle": "eligible"},
            {"source": "decision", "target": "approval", "sourceHandle": "manual_review"},
            {"source": "decision", "target": "clarify", "sourceHandle": "clarification"},
            {"source": "decision", "target": "balance", "sourceHandle": "status_question"},
            {"source": "approval", "target": "ledger", "sourceHandle": "approved"},
            {"source": "approval", "target": "wait", "sourceHandle": "pending"},
            {"source": "ledger", "target": "ack"}, {"source": "balance", "target": "status"},
        ],
    }


async def retrieve(query, tenant_id):
    return [{"title": "Synthetic policy", "content": "Honest feedback earns a simulated reward after human approval."}] if query and tenant_id == "tenant-a" else []


async def evaluate(inputs, policy_json, tenant_id):
    return {"eligible": "review" in inputs.get("reply_text", "").lower() and len(policy_json) > 2, "confidence": 0.92, "reason": "Concrete synthetic feedback supplied.", "evidence": ["review"]}


class WorkflowEngineTests(unittest.TestCase):
    def run_graph(self, payload, run_id="run-1", prior_state=None, definition=None, evaluator=evaluate):
        return asyncio.run(run_workflow(validate_workflow(definition or graph()), tenant_id="tenant-a", run_id=run_id,
                                        payload=payload, prior_state=prior_state, retrieve=retrieve, evaluate=evaluator))

    def test_campaign_builds_draft_only_and_schedules_automatic_simulated_followup(self):
        result = self.run_graph({"event_type": "campaign", "recipients": [{"name": "Synthetic A"}]})
        self.assertEqual(result["outreach"]["status"], "draft_only")
        self.assertFalse(result["outreach"]["externalDelivery"])
        self.assertEqual(result["follow_up"]["status"], "scheduled_simulation")
        self.assertFalse(result["follow_up"]["externalDelivery"])
        self.assertIsNotNone(result["follow_up"]["due_at"])

    def test_review_reply_requires_a_human_before_simulated_credit(self):
        calls = {"count": 0}
        async def counted_evaluate(inputs, policy, tenant):
            calls["count"] += 1
            return await evaluate(inputs, policy, tenant)
        first = self.run_graph({"event_type": "reply", "reply_text": "I reviewed this feature and found it useful."}, evaluator=counted_evaluate)
        self.assertEqual(first["approval"]["status"], "awaiting_human")
        self.assertNotIn("ledger", first)
        approved = self.run_graph({"event_type": "reply", "reply_text": "I reviewed this feature and found it useful.", "human_approved": True, "approved_by": "reviewer-1", "_resume_at": "approval"}, prior_state=first, evaluator=counted_evaluate)
        self.assertEqual(calls["count"], 1, "Resuming human approval must not reevaluate a different model response.")
        self.assertEqual(approved["ledger"]["status"], "simulated_credited")
        self.assertEqual(approved["ledger"]["amount"], 10)
        self.assertFalse(approved["ledger"]["externalTransfer"])
        self.assertIn("completion_reply_draft", approved)

    def test_unclear_claim_routes_to_clarification_without_credit(self):
        result = self.run_graph({"event_type": "reply", "reply_text": "Done"})
        self.assertIn("clarification_draft", result)
        self.assertNotIn("approval", result)
        self.assertNotIn("ledger", result)

    def test_provider_failure_pauses_for_manual_review_and_records_override_basis(self):
        async def unavailable(*_):
            return {"eligible": False, "manual_review_required": True, "confidence": 0, "provider": "unavailable", "reason": "Provider unavailable."}
        first = self.run_graph({"event_type": "reply", "reply_text": "I reviewed this feature and found it useful."}, evaluator=unavailable)
        self.assertTrue(any(event.get("route") == "manual_review" for event in first["events"]))
        self.assertEqual(first["approval"]["status"], "awaiting_human")
        self.assertEqual(first["review_evaluation"]["eligible"], False)
        self.assertNotIn("ledger", first)
        note = "I checked the reply against the policy."
        approved = self.run_graph({"event_type": "reply", "reply_text": "I reviewed this feature and found it useful.", "human_approved": True, "approved_by": "reviewer-1", "manual_review_note": note, "_resume_at": "approval"}, prior_state=first, evaluator=unavailable)
        self.assertEqual(approved["ledger"]["status"], "simulated_credited")
        self.assertEqual(approved["ledger"]["approvalBasis"], "manual_review")
        self.assertEqual(approved["approval"]["basis"], "manual_review")
        self.assertEqual(approved["approval"]["manualReviewNote"], note)

    def test_status_question_reads_existing_ledger_and_drafts_reply(self):
        credited = {"ledger": {"status": "simulated_credited", "amount": 10, "currency": "USD"}, "follow_up": {"status": "scheduled_simulation", "due_at": "2099-01-01T00:00:00+00:00"}}
        async def unexpected_evaluation(*_):
            raise AssertionError("A ledger status lookup must not call the review model.")
        result = self.run_graph({"event_type": "status_question", "reply_text": "Was my reward credited?"}, prior_state=credited, evaluator=unexpected_evaluation)
        self.assertEqual(result["balance"]["status"], "simulated_credited")
        self.assertIn("simulated_credited", result["status_reply_draft"])
        self.assertIn("no external payment", result["status_reply_draft"].lower())
        self.assertEqual(result["follow_up"]["status"], "cancelled_after_reply")

    def test_graph_rejects_cycles_dangling_edges_and_incomplete_branch_routes(self):
        cyclic = graph()
        cyclic["edges"].append({"source": "ack", "target": "trigger"})
        with self.assertRaisesRegex(WorkflowValidationError, "acyclic"):
            validate_workflow(cyclic)
        dangling = graph()
        dangling["edges"][0]["target"] = "missing"
        with self.assertRaisesRegex(WorkflowValidationError, "existing"):
            validate_workflow(dangling)
        missing_route = graph()
        missing_route["edges"] = [edge for edge in missing_route["edges"] if not (edge["source"] == "decision" and edge["sourceHandle"] == "manual_review")]
        with self.assertRaisesRegex(WorkflowValidationError, "eligible, manual_review, clarification"):
            validate_workflow(missing_route)

    def test_disallowed_operator_is_rejected(self):
        definition = copy.deepcopy(graph())
        definition["nodes"][0]["type"] = "python"
        with self.assertRaisesRegex(WorkflowValidationError, "Unsupported node"):
            validate_workflow(definition)


if __name__ == "__main__":
    unittest.main()
