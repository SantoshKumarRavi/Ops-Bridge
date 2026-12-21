import unittest
from datetime import datetime, timedelta, timezone

from app.application_agents import ApplicationInput, Listing, pending_handoffs
from app.workflow_engine import WorkflowValidationError, run_workflow, validate_workflow, workflow_catalog


def job(listing_id="fit", **changes):
    return {
        "board": "demo", "listing_id": listing_id, "employer_id": "synthetic-co",
        "requisition_id": listing_id, "title": "Platform Engineer", "location": "India",
        "work_mode": "remote", "posted_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
        "original_post_verified": True, "required_skills": ["Python"], "min_years": 3,
        "required_fields": ["availability"],
        **changes,
    }


PROFILE = {"resume_ref": "fixture-resume", "skills": ["python"], "years": 4,
           "answers": {"availability": {"value": "Four weeks", "source": "fixture-profile"}}}


def node(kind, **settings):
    return {"id": kind, "type": kind, "settings": settings}


def graph(nodes, edges=()):
    return validate_workflow({"name": "Synthetic test", "nodes": nodes, "edges": [
        {"source": source, "sourceHandle": handle, "target": target}
        for source, handle, target in edges
    ]})


async def unexpected_provider(*_):
    raise AssertionError("Application agents must not call a provider.")


class ApplicationAgentsTests(unittest.IsolatedAsyncioTestCase):
    async def run_agents(self, definition, *, prior=None, lookup=None, **application):
        return await run_workflow(definition, tenant_id="fixture", run_id="run", payload={"application": application},
                                  retrieve=unexpected_provider, evaluate=unexpected_provider, prior_state=prior,
                                  lookup_applications=lookup, resume_application=prior is not None)

    async def test_discovery_emits_normalized_listings_and_search_coverage(self):
        definition = graph([node("job_discovery", boards=["demo", "other"], keywords=["Engineer"],
                                 work_modes=["remote", "onsite"], location="India")])
        state = await self.run_agents(definition, listings=[job(), job("excluded", work_mode="hybrid")],
                                      search_observations=[{"board": "demo", "keyword": "Engineer", "work_mode": "remote",
                                                            "status": "partial", "evidence": "Fixture result limit"}])
        result = state["application_agents"]["job_discovery"]
        self.assertEqual([item["listing_id"] for item in result["outputs"]["discovered"]], ["fit"])
        self.assertEqual([item["status"] for item in result["coverage"]], ["partial", "unverified", "unverified", "unverified"])

    async def test_history_matches_requisition_across_boards_and_saved_decision(self):
        same_requisition = job("other-id", board="elsewhere", requisition_id="fit")
        previously_decided = Listing.model_validate(job("saved"))
        async def lookup(_):
            return [{"job_key": previously_decided.key, "listing_key": previously_decided.listing_key,
                     "status": "skip", "record_ref": "saved-record"}]
        state = await self.run_agents(graph([node("job_history")]), lookup=lookup,
                                      listings=[job(), same_requisition, job("saved")])
        outputs = state["application_agents"]["job_history"]["outputs"]
        self.assertEqual(outputs["new"][0]["listing_id"], "fit")
        self.assertEqual(outputs["duplicate"][0]["job"]["listing_id"], "other-id")
        self.assertEqual(outputs["previously_decided"][0]["record_ref"], "saved-record")

    async def test_cli_import_normalizes_identity_and_zero_applicants(self):
        imported = {"source": "indeed", "title": "Synthetic Engineer", "company": "Fixture Labs",
                    "location": "India", "url": "https://example.test/viewjob?jk=distinct&tracking=ignored",
                    "applicant_count": 0, "work_mode": "work from home",
                    "posted_at": job()["posted_at"], "age_evidence": "original_posted"}
        alternative = {**imported, "url": "https://example.test/viewjob?tracking=varies&jk=distinct"}
        state = await self.run_agents(graph([node("job_discovery")]), imported_listings=[imported, alternative])
        listings = state["application_agents"]["job_discovery"]["outputs"]["discovered"]
        self.assertEqual(listings[0]["listing_id"], listings[1]["listing_id"])
        self.assertEqual(listings[0]["employer_id"], "fixture-labs")
        self.assertEqual(listings[0]["applicant_max"], 0)
        self.assertTrue(listings[0]["original_post_verified"])
        self.assertEqual(listings[0]["work_mode"], "remote")

    async def test_screen_routes_apply_skip_and_unresolved_evidence(self):
        state = await self.run_agents(graph([node("job_screen", excluded_employers=["excluded"],
                                                  applicant_limit=100)]), profile=PROFILE,
                                      listings=[job(applicant_max=99), job("skip", employer_id="excluded"),
                                                job("review", original_post_verified=False)])
        outputs = state["application_agents"]["job_screen"]["outputs"]
        self.assertEqual(outputs["apply"][0]["job"]["listing_id"], "fit")
        self.assertIn("Employer is excluded.", outputs["skip"][0]["reasons"])
        self.assertIn("Original posting time needs evidence.", outputs["needs_review"][0]["reasons"])

    async def test_prepare_reports_missing_evidence_and_preserves_answer_provenance(self):
        state = await self.run_agents(graph([node("job_prepare")]), profile=PROFILE,
                                      fits=[{"job": job()}, {"job": job("needs-answer", required_fields=["work_auth"])}])
        outputs = state["application_agents"]["job_prepare"]["outputs"]
        self.assertEqual(outputs["ready"][0]["answers"]["availability"]["source"], "fixture-profile")
        self.assertEqual(outputs["needs_review"][0]["reasons"], ["Missing supported answer: work_auth."])

    async def test_portal_requires_matching_receipt_and_emits_next_action(self):
        definition = graph([node("job_portal")])
        drafts = [{"job": job(), "resume_ref": "fixture-resume", "answers": PROFILE["answers"]}]
        state = await self.run_agents(definition, drafts=drafts,
                                      portal_results={"demo/fit": {"status": "manual_step", "next_action": "Attach fixture."},
                                                      "demo/other": {"status": "receipt_seen", "receipt": "other-receipt"}})
        self.assertEqual(pending_handoffs(state), {"demo/fit"})
        self.assertEqual(state["application_agents"]["job_portal"]["outputs"]["handoff"][0]["next_action"], "Attach fixture.")
        state = await self.run_agents(definition, drafts=drafts, prior=state,
                                      portal_results={"demo/fit": {"status": "receipt_seen", "receipt": "synthetic-receipt"}})
        self.assertFalse(pending_handoffs(state))
        self.assertEqual(state["application_agents"]["job_portal"]["outputs"]["simulated_submission"][0]["receipt"], "synthetic-receipt")

    async def test_tracker_deduplicates_retries_and_rejects_receiptless_submission(self):
        definition = graph([node("job_track")])
        outcome = {"job": job(), "status": "skip"}
        first = await self.run_agents(definition, outcomes=[outcome, outcome])
        second = await self.run_agents(definition, outcomes=[outcome])
        self.assertEqual(first["application_agents"], second["application_agents"])
        self.assertEqual(len(first["application_agents"]["job_track"]["outputs"]["recorded"]), 1)
        with self.assertRaisesRegex(WorkflowValidationError, "requires a receipt"):
            await self.run_agents(definition, outcomes=[{**outcome, "status": "simulated_submission"}])

    async def test_saved_graph_joins_unequal_branch_lengths(self):
        definition = graph([node("trigger"), node("job_discovery"), node("job_history"),
                            node("job_screen", excluded_employers=["excluded"]), node("job_prepare"),
                            node("job_portal"), node("job_track")], [
            ("trigger", "default", "job_discovery"),
            ("job_discovery", "discovered", "job_history"),
            ("job_history", "new", "job_screen"),
            ("job_screen", "apply", "job_prepare"),
            ("job_screen", "skip", "job_track"),
            ("job_prepare", "ready", "job_portal"),
            ("job_portal", "handoff", "job_track"),
            ("job_portal", "simulated_submission", "job_track"),
        ])
        listings = [job(), job("skip", employer_id="excluded")]
        first = await self.run_agents(definition, listings=listings, profile=PROFILE)
        self.assertEqual({item["status"] for item in first["application_agents"]["job_track"]["outputs"]["recorded"]},
                         {"skip", "handoff"})
        final = await self.run_agents(definition, prior=first, listings=listings, profile=PROFILE,
                                      portal_results={"demo/fit": {"status": "receipt_seen", "receipt": "fixture"}})
        self.assertEqual({item["status"] for item in final["application_agents"]["job_track"]["outputs"]["recorded"]},
                         {"skip", "simulated_submission"})
        self.assertEqual(sum(event["node"] == "job_track" for event in final["events"]), 1)

    def test_catalog_and_bad_connections(self):
        catalog = [item for item in workflow_catalog() if item.get("group")]
        self.assertEqual(len(catalog), 6)
        self.assertTrue(all("defaultSettings" in entry and "settingsSchema" in entry for entry in catalog))
        with self.assertRaisesRegex(WorkflowValidationError, "Incompatible application connection"):
            graph([node("job_discovery"), node("job_portal")], [("job_discovery", "discovered", "job_portal")])
        with self.assertRaisesRegex(WorkflowValidationError, "max_age_hours"):
            graph([node("job_discovery", max_age_hours=-1)])
        self.assertFalse(ApplicationInput().listings)
