"""Typed, synthetic candidate-side workflow operators."""
from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import re
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, model_validator


Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9._:-]{1,100}$")]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
WorkMode = Literal["remote", "hybrid", "onsite"]
Disposition = Literal["apply", "skip", "needs_review", "handoff", "simulated_submission", "duplicate", "previously_decided"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DiscoverySettings(Contract):
    boards: list[Identifier] = Field(default_factory=list, max_length=12)
    keywords: list[Text] = Field(default_factory=list, max_length=20)
    max_age_hours: int = Field(default=24, ge=1, le=720)
    location: str = Field(default="", max_length=100)
    work_modes: list[WorkMode | Literal["any"]] = Field(default_factory=list, max_length=4)


class ScreenSettings(Contract):
    excluded_employers: list[Identifier] = Field(default_factory=list, max_length=30)
    excluded_employer_types: list[Identifier] = Field(default_factory=list, max_length=10)
    max_age_hours: int = Field(default=24, ge=1, le=720)
    applicant_limit: int | None = Field(default=None, ge=1)
    allowed_locations: list[Text] = Field(default_factory=list, max_length=10)
    allowed_work_modes: list[WorkMode] = Field(default_factory=list, max_length=3)
    min_salary_by_mode: dict[WorkMode, Annotated[float, Field(ge=0)]] = Field(default_factory=dict)
    require_direct_employer: bool = False


class PrepareSettings(Contract):
    required_fields: list[Identifier] = Field(default_factory=list, max_length=20)


class Listing(Contract):
    board: Identifier
    listing_id: Identifier
    employer_id: Identifier
    requisition_id: Identifier | None = None
    title: Text
    description: str = Field(default="", max_length=3000)
    location: str = Field(default="", max_length=100)
    work_mode: WorkMode | None = None
    posted_at: datetime | None = None
    original_post_verified: bool = False
    required_skills: list[Text] = Field(default_factory=list, max_length=20)
    min_years: float | None = Field(default=None, ge=0)
    applicant_min: int | None = Field(default=None, ge=0)
    applicant_max: int | None = Field(default=None, ge=0)
    employer_type: Identifier | None = None
    salary_max: float | None = Field(default=None, ge=0, description="Annual compensation in the same units as the configured floor.")
    required_fields: list[Identifier] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_applicant_range(self):
        if self.applicant_min is not None and self.applicant_max is not None and self.applicant_min > self.applicant_max:
            raise ValueError("The minimum applicant count exceeds the maximum.")
        return self

    @property
    def listing_key(self):
        return f"{self.board.casefold()}/{self.listing_id.casefold()}"

    @property
    def key(self):
        if self.requisition_id:
            return f"requisition/{self.employer_id.casefold()}/{self.requisition_id.casefold()}"
        return f"listing/{self.listing_key}"

    @property
    def age_hours(self):
        if self.posted_at is None or self.posted_at.tzinfo is None:
            return None
        return (datetime.now(timezone.utc) - self.posted_at).total_seconds() / 3600


class ImportedListing(BaseModel):
    """Discovery CLI listing fields needed by the catalog, including optional verified evidence."""
    source: Identifier
    title: Text
    company: Text
    url: HttpUrl
    source_id: Identifier | None = None
    requisition_id: Identifier | None = None
    description: str | None = None
    location: str | None = None
    work_mode: str | None = None
    posted_at: datetime | None = None
    age_evidence: str | None = None
    applicant_count: int | None = Field(default=None, ge=0)
    applicant_min: int | None = Field(default=None, ge=0)
    applicant_max: int | None = Field(default=None, ge=0)
    employer_type: Identifier | None = None
    salary_lpa_max: float | None = Field(default=None, ge=0)
    required_skills: list[Text] = Field(default_factory=list, max_length=20)
    min_years: float | None = Field(default=None, ge=0)
    required_fields: list[Identifier] = Field(default_factory=list, max_length=20)

    def normalize(self):
        url = urlsplit(str(self.url))
        job_query = urlencode(sorted((key, value) for key, value in parse_qsl(url.query)
                                     if key.casefold() in {"jk", "gh_jid", "jobid", "job_id", "requisitionid"}))
        identity = f"{url.hostname}{url.path.rstrip('/')}?{job_query}"
        employer = re.sub(r"[^a-z0-9]+", "-", self.company.casefold()).strip("-")
        employer = employer if 0 < len(employer) <= 100 else sha256(self.company.casefold().encode()).hexdigest()
        mode = (self.work_mode or "").strip().casefold()
        mode = {"on site": "onsite", "on-site": "onsite", "work from office": "onsite", "work from home": "remote"}.get(mode, mode)
        return Listing(
            board=self.source, listing_id=self.source_id or sha256(identity.encode()).hexdigest(),
            employer_id=employer, requisition_id=self.requisition_id, title=self.title,
            description=(self.description or "")[:3000], location=(self.location or "")[:100],
            work_mode=mode if mode in {"remote", "hybrid", "onsite"} else None, posted_at=self.posted_at,
            original_post_verified=self.age_evidence in {"first_published", "original_posted"},
            applicant_min=self.applicant_count if self.applicant_count is not None else self.applicant_min,
            applicant_max=self.applicant_count if self.applicant_count is not None else self.applicant_max,
            employer_type=self.employer_type, salary_max=self.salary_lpa_max, min_years=self.min_years,
            required_skills=self.required_skills, required_fields=self.required_fields,
        )


class Answer(Contract):
    value: Text
    source: Identifier


class Profile(Contract):
    resume_ref: Identifier | None = None
    skills: list[Text] = Field(default_factory=list, max_length=40)
    years: float | None = Field(default=None, ge=0)
    answers: dict[Identifier, Answer] = Field(default_factory=dict, max_length=30)


class Fit(Contract):
    job: Listing
    evidence: list[Text] = Field(default_factory=list, max_length=30)


class Draft(Contract):
    job: Listing
    resume_ref: Identifier
    answers: dict[Identifier, Answer] = Field(default_factory=dict, max_length=30)


class Outcome(Contract):
    job: Listing
    status: Disposition
    reasons: list[Text] = Field(default_factory=list, max_length=45)
    next_action: Text | None = None
    receipt: Identifier | None = None
    record_ref: Identifier | None = None


class SearchObservation(Contract):
    board: Identifier
    keyword: str = Field(default="", max_length=500)
    work_mode: WorkMode | Literal["any"] = "any"
    status: Literal["complete", "partial", "failed"]
    evidence: Text


class PortalResult(Contract):
    status: Literal["form_ready", "manual_step", "receipt_seen"]
    next_action: Text | None = None
    receipt: Identifier | None = None


class ApplicationInput(Contract):
    listings: list[Listing] = Field(default_factory=list, max_length=60)
    imported_listings: list[ImportedListing] = Field(default_factory=list, max_length=60)
    search_observations: list[SearchObservation] = Field(default_factory=list, max_length=200)
    profile: Profile = Field(default_factory=Profile)
    fits: list[Fit] = Field(default_factory=list, max_length=60)
    drafts: list[Draft] = Field(default_factory=list, max_length=60)
    outcomes: list[Outcome] = Field(default_factory=list, max_length=60)
    portal_results: dict[str, PortalResult] = Field(default_factory=dict, max_length=60)


# Handle values describe the wire format; a node may leave any branch unwired.
AGENTS = {
    "job_discovery": ("Discover jobs", DiscoverySettings, (), {"discovered": "listings"}),
    "job_history": ("Check application history", Contract, ("listings",),
                    {"new": "listings", "duplicate": "outcomes", "previously_decided": "outcomes"}),
    "job_screen": ("Screen and verify fit", ScreenSettings, ("listings",),
                   {"apply": "fits", "skip": "outcomes", "needs_review": "outcomes"}),
    "job_prepare": ("Prepare application", PrepareSettings, ("fits",),
                    {"ready": "drafts", "needs_review": "outcomes"}),
    "job_portal": ("Handle application step", Contract, ("drafts",),
                   {"handoff": "outcomes", "needs_review": "outcomes", "simulated_submission": "outcomes"}),
    "job_track": ("Track outcome", Contract, ("fits", "outcomes"), {"recorded": "outcomes"}),
}
BATCH_MODELS = {"listings": Listing, "fits": Fit, "drafts": Draft, "outcomes": Outcome}


def catalog_entry(kind):
    label, settings, accepts, outputs = AGENTS[kind]
    return {"type": kind, "label": label, "group": "Job application agents",
            "inputs": accepts, "outputs": outputs, "defaultSettings": settings().model_dump(),
            "settingsSchema": settings.model_json_schema()}


def discover(settings, inputs):
    boards = [board.casefold() for board in settings.boards]
    modes = settings.work_modes
    keywords = [word.casefold() for word in settings.keywords]
    listings = [*inputs.listings, *(listing.normalize() for listing in inputs.imported_listings)]
    found = []
    for job in listings:
        if boards and job.board.casefold() not in boards:
            continue
        if modes and "any" not in modes and job.work_mode and job.work_mode not in modes:
            continue
        if settings.location and job.location and settings.location.casefold() not in job.location.casefold():
            continue
        if keywords and not any(word in f"{job.title} {job.description}".casefold() for word in keywords):
            continue
        age = job.age_hours
        if age is not None and job.original_post_verified and age > settings.max_age_hours:
            continue
        found.append(job)

    observations = {(item.board.casefold(), item.keyword.casefold(), item.work_mode): item
                    for item in inputs.search_observations}
    requested = [(board, keyword, mode)
                 for board in boards or list(dict.fromkeys(job.board.casefold() for job in listings))
                 for keyword in keywords or [""] for mode in modes or ["any"]]
    coverage = [
        observations[key].model_dump() if key in observations else
        {"board": key[0], "keyword": key[1], "work_mode": key[2], "status": "unverified",
         "evidence": "No search observation supplied for this pass."}
        for key in dict.fromkeys([*requested, *observations])
    ]
    return {"discovered": found}, {"coverage": coverage, "imported": len(listings)}


async def check_history(listings, lookup):
    output = {"new": [], "duplicate": [], "previously_decided": []}
    records = await lookup(listings) if lookup and listings else []
    known = {}
    for record in records:
        for identity in (record["job_key"], record["listing_key"]):
            known.setdefault(identity, record)
    seen = set()
    for job in listings:
        by_job, by_listing = known.get(job.key), known.get(job.listing_key)
        record = by_listing if by_listing and by_listing["status"] == "simulated_submission" else by_job or by_listing
        duplicate = (record and record["status"] == "simulated_submission") or bool({job.key, job.listing_key} & seen)
        if duplicate or record:
            status = "duplicate" if duplicate else "previously_decided"
            output[status].append(Outcome(job=job, status=status,
                                          reasons=["Matching application history." if record else "Repeated in this batch."],
                                          record_ref=record["record_ref"] if record else None))
        else:
            output["new"].append(job)
        seen.update((job.key, job.listing_key))
    return output


def screen(settings, profile, listings):
    output = {"apply": [], "skip": [], "needs_review": []}
    excluded_employers = {item.casefold() for item in settings.excluded_employers}
    skills = {skill.casefold() for skill in profile.skills}
    for job in listings:
        reject, unresolved, evidence = [], [], []
        if job.employer_id.casefold() in excluded_employers:
            reject.append("Employer is excluded.")
        if job.employer_type in settings.excluded_employer_types:
            reject.append("Employer type is excluded.")
        if settings.require_direct_employer and job.employer_type not in {"direct", "direct_non_mnc"}:
            (reject if job.employer_type else unresolved).append("Direct employer eligibility needs confirmation.")
        age = job.age_hours
        if age is None or age < 0 or not job.original_post_verified:
            unresolved.append("Original posting time needs evidence.")
        elif age > settings.max_age_hours:
            reject.append("Listing is older than the configured window.")
        else:
            evidence.append("Verified posting is within the configured window.")
        if settings.applicant_limit is not None:
            if job.applicant_min is not None and job.applicant_min >= settings.applicant_limit:
                reject.append("Applicant count meets or exceeds the configured limit.")
            elif job.applicant_max is None or job.applicant_max >= settings.applicant_limit:
                unresolved.append("Applicant count below the limit needs evidence.")
        if settings.allowed_locations:
            if not job.location:
                unresolved.append("Work location is missing.")
            elif not any(location.casefold() in job.location.casefold() for location in settings.allowed_locations):
                reject.append("Work location is outside the configured locations.")
        if settings.allowed_work_modes:
            if not job.work_mode:
                unresolved.append("Work mode is missing.")
            elif job.work_mode not in settings.allowed_work_modes:
                reject.append("Work mode is outside the configured modes.")
        floor = settings.min_salary_by_mode.get(job.work_mode)
        if floor is not None:
            if job.salary_max is None:
                unresolved.append("Compensation needs verification.")
            elif job.salary_max < floor:
                reject.append("Maximum compensation is below the configured floor.")
        elif settings.min_salary_by_mode and not job.work_mode:
            unresolved.append("Work mode is needed to establish the compensation floor.")
        if job.min_years is not None:
            if profile.years is None:
                unresolved.append("Applicant experience needs evidence.")
            elif profile.years < job.min_years:
                reject.append("Supported experience falls below the stated minimum.")
            else:
                evidence.append("Supported experience meets the stated minimum.")
        if not job.required_skills:
            unresolved.append("Required skills need verification.")
        elif any(skill.casefold() not in skills for skill in job.required_skills):
            unresolved.append("Profile evidence is missing for one or more required skills.")
        else:
            evidence.append("All listed required skills are supported by the supplied profile.")
        if reject or unresolved:
            status = "skip" if reject else "needs_review"
            output[status].append(Outcome(job=job, status=status, reasons=[*reject, *unresolved],
                                          next_action="Verify the unresolved evidence." if unresolved and not reject else None))
        else:
            output["apply"].append(Fit(job=job, evidence=evidence))
    return output


def prepare(settings, profile, fits):
    output = {"ready": [], "needs_review": []}
    for fit in fits:
        required = dict.fromkeys([*settings.required_fields, *fit.job.required_fields])
        missing = [name for name in required if name not in profile.answers]
        if not profile.resume_ref or missing:
            reasons = [f"Missing supported answer: {name}." for name in missing]
            if not profile.resume_ref:
                reasons.append("Résumé reference is missing.")
            output["needs_review"].append(Outcome(job=fit.job, status="needs_review", reasons=reasons,
                                                  next_action="Supply the missing résumé or answer evidence."))
        else:
            output["ready"].append(Draft(job=fit.job, resume_ref=profile.resume_ref,
                                         answers={name: profile.answers[name] for name in required}))
    return output


def handle_portal(inputs, drafts):
    output = {"handoff": [], "needs_review": [], "simulated_submission": []}
    for draft in drafts:
        job = draft.job
        observed = inputs.portal_results.get(job.listing_key)
        missing = [field for field in job.required_fields if field not in draft.answers]
        if missing:
            output["needs_review"].append(Outcome(job=job, status="needs_review",
                                                  reasons=[f"Missing supported answer: {field}." for field in missing],
                                                  next_action="Supply an updated draft with the missing evidence."))
        elif observed and observed.status == "receipt_seen" and observed.receipt:
            output["simulated_submission"].append(Outcome(job=job, status="simulated_submission", receipt=observed.receipt,
                                                           reasons=["Matching simulated portal receipt observed."]))
        else:
            action = observed.next_action if observed else None
            output["handoff"].append(Outcome(job=job, status="handoff", reasons=["No matching simulated receipt."],
                                             next_action=action or "Complete the simulated form and supply the listing receipt."))
    return output


def pending_handoffs(state):
    return {
        Listing.model_validate(item["job"]).listing_key
        for result in state.get("application_agents", {}).values() if result["type"] == "job_portal"
        for item in result["outputs"]["handoff"]
    }


def track(fits, outcomes):
    recorded = {}
    for item in [*(Outcome(job=fit.job, status="apply", reasons=fit.evidence) for fit in fits), *outcomes]:
        if item.status == "simulated_submission" and not item.receipt:
            raise ValueError("A simulated submission requires a receipt.")
        key = (item.job.key, item.status)
        reference = item.record_ref if item.status in {"duplicate", "previously_decided"} else sha256("/".join(key).encode()).hexdigest()
        recorded.setdefault(key, item.model_copy(update={"record_ref": reference}))
    return {"recorded": list(recorded.values())}


async def execute(kind, settings, inputs, batches, lookup):
    if kind == "job_discovery":
        return discover(settings, inputs)
    if kind == "job_history":
        return await check_history(batches["listings"], lookup), {}
    if kind == "job_screen":
        return screen(settings, inputs.profile, batches["listings"]), {}
    if kind == "job_prepare":
        return prepare(settings, inputs.profile, batches["fits"]), {}
    if kind == "job_portal":
        return handle_portal(inputs, batches["drafts"]), {}
    return track(batches["fits"], batches["outcomes"]), {}
