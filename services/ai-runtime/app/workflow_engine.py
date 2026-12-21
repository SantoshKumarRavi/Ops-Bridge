"""User-authored, validated workflow DAGs compiled into LangGraph at run time.

Workflow definitions select allow-listed operators; they never contain Python,
SQL, shell commands, URLs, credentials, or arbitrary agent tools.
"""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from operator import add, or_
from typing import Annotated, Any, Awaitable, Callable, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import ValidationError

from . import application_agents as applications

NODE_TYPES = {
    "trigger": "Event trigger",
    "outreach": "Draft outreach",
    "reply_router": "Route reply or follow-up",
    "policy_rag": "Tenant policy retrieval",
    "review_evaluation": "Review claim evaluation",
    "decision_router": "Route review or status question",
    "clarification": "Draft clarification",
    "approval_gate": "Human approval gate",
    "approval_wait": "Wait for human approval",
    "simulated_ledger": "Simulated reward ledger",
    "acknowledgement": "Draft completion reply",
    "balance_lookup": "Reward status lookup",
    "status_reply": "Draft status reply",
    "follow_up": "Schedule follow-up",
    "workflow_task": "Draft or record a workflow task",
    "human_checkpoint": "Human checkpoint",
    **{kind: spec[0] for kind, spec in applications.AGENTS.items()},
}

BRANCH_HANDLES = {
    "reply_router": ("reply", "awaiting_reply"),
    "decision_router": ("eligible", "manual_review", "clarification", "status_question"),
    "approval_gate": ("approved", "pending"),
    "human_checkpoint": ("approved", "pending"),
}
EDGE_HANDLES = {"default", "revise", *set().union(*BRANCH_HANDLES.values())}

class WorkflowState(TypedDict, total=False):
    input: dict[str, Any]
    run_id: str
    resume_at: str
    events: Annotated[list[dict[str, Any]], add]
    application_agents: Annotated[dict[str, Any], or_]
    event: str
    route: str
    outreach: dict[str, Any]
    policy_sources: list[dict[str, Any]]
    review_evaluation: dict[str, Any]
    approval: dict[str, Any]
    approval_wait: dict[str, Any]
    ledger: dict[str, Any]
    balance: dict[str, Any]
    follow_up: dict[str, Any]
    clarification_draft: str
    status_reply_draft: str
    completion_reply_draft: str
    tasks: dict[str, Any]
    checkpoint: dict[str, Any]
    checkpoint_decisions: list[dict[str, Any]]


class WorkflowValidationError(ValueError):
    pass


def workflow_catalog():
    return [
        applications.catalog_entry(kind) if kind in applications.AGENTS else {"type": kind, "label": label}
        for kind, label in NODE_TYPES.items()
    ]


def parse_application(model, data, context):
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        fields = ", ".join(".".join(map(str, item["loc"])) or "input" for item in exc.errors())
        raise WorkflowValidationError(f"Invalid {context}: {fields}.") from exc


def validate_workflow(definition: dict[str, Any]) -> dict[str, Any]:
    name = definition.get("name")
    nodes = definition.get("nodes")
    edges = definition.get("edges")
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise WorkflowValidationError("Workflow name must contain 1 to 120 characters.")
    if not isinstance(nodes, list) or not 1 <= len(nodes) <= 40:
        raise WorkflowValidationError("A workflow must contain between 1 and 40 nodes.")
    if not isinstance(edges, list) or len(edges) > 100:
        raise WorkflowValidationError("A workflow can contain up to 100 edges.")
    ids: set[str] = set()
    normalized_nodes = []
    for node in nodes:
        if not isinstance(node, dict):
            raise WorkflowValidationError("Each node must be an object.")
        node_id, kind = node.get("id"), node.get("type")
        if not isinstance(node_id, str) or not node_id.replace("_", "").isalnum() or len(node_id) > 48:
            raise WorkflowValidationError("Node IDs must be short alphanumeric identifiers with optional underscores.")
        if node_id in ids:
            raise WorkflowValidationError(f"Duplicate node ID: {node_id}.")
        if not isinstance(kind, str) or kind not in NODE_TYPES:
            raise WorkflowValidationError(f"Unsupported node type: {kind}.")
        settings = node.get("settings", {})
        if not isinstance(settings, dict) or len(json.dumps(settings, ensure_ascii=False)) > 4000:
            raise WorkflowValidationError(f"Settings for {node_id} must be an object under 4 KB.")
        if kind in applications.AGENTS:
            parse_application(applications.AGENTS[kind][1], settings, f"settings for {node_id}")
        position = node.get("position", {"x": 60, "y": 60})
        if not isinstance(position, dict) or any(not isinstance(position.get(axis, 0), int) or isinstance(position.get(axis, 0), bool) or not 0 <= position.get(axis, 0) <= 5000 for axis in ("x", "y")):
            raise WorkflowValidationError(f"Position for {node_id} must use integer coordinates from 0 to 5000.")
        ids.add(node_id)
        normalized_nodes.append({"id": node_id, "type": kind, "label": str(node.get("label", NODE_TYPES[kind]))[:100], "settings": settings, "position": position})
    normalized_edges = []
    types = {node["id"]: node["type"] for node in normalized_nodes}
    if len(nodes) == 1 and next(iter(types.values())) not in {"trigger", *applications.AGENTS}:
        raise WorkflowValidationError("A single-node workflow must use a trigger or application agent.")
    outgoing: dict[str, list[str]] = defaultdict(list)
    application_edges: set[tuple[str, str, str]] = set()
    indegree = {node_id: 0 for node_id in ids}
    for edge in edges:
        if not isinstance(edge, dict) or any(not isinstance(edge.get(key), str) or edge[key] not in ids for key in ("source", "target")):
            raise WorkflowValidationError("Each edge must connect existing source and target nodes.")
        source, target = edge["source"], edge["target"]
        if source == target:
            raise WorkflowValidationError("Self-referencing edges are not allowed.")
        handle = edge.get("sourceHandle", "default")
        if not isinstance(handle, str):
            raise WorkflowValidationError("Unsupported edge branch handle.")
        source_agent = applications.AGENTS.get(types[source])
        target_agent = applications.AGENTS.get(types[target])
        if source_agent:
            output_type = source_agent[3].get(handle)
            if not target_agent or not output_type or output_type not in target_agent[2]:
                raise WorkflowValidationError(f"Incompatible application connection: {source}.{handle} to {target}.")
            if (source, handle, target) in application_edges:
                raise WorkflowValidationError(f"Application connection {source}.{handle} to {target} already exists.")
            application_edges.add((source, handle, target))
        elif target_agent:
            if types[source] != "trigger" or handle != "default":
                raise WorkflowValidationError(f"Connect {target} from a compatible application output or the event trigger.")
        elif handle not in EDGE_HANDLES:
            raise WorkflowValidationError("Unsupported edge branch handle.")
        normalized_edges.append({"source": source, "target": target, "sourceHandle": handle})
        outgoing[source].append(target)
        indegree[target] += 1
    starts = [node_id for node_id, degree in indegree.items() if degree == 0]
    queue = deque(starts)
    degree = indegree.copy()
    order = []
    while queue:
        node_id = queue.popleft()
        order.append(node_id)
        for target in outgoing[node_id]:
            degree[target] -= 1
            if degree[target] == 0:
                queue.append(target)
    if len(order) != len(ids):
        raise WorkflowValidationError("Workflow edges must form an acyclic graph.")
    if sum(node["type"] == "approval_gate" for node in normalized_nodes) > 1:
        raise WorkflowValidationError("A workflow can contain at most one approval gate per run.")
    for node_id, targets in outgoing.items():
        node_type = next(node["type"] for node in normalized_nodes if node["id"] == node_id)
        handles = [edge["sourceHandle"] for edge in normalized_edges if edge["source"] == node_id]
        if node_type in BRANCH_HANDLES:
            required = BRANCH_HANDLES[node_type]
            if len(set(handles)) != len(handles) or not set(required).issubset(handles):
                raise WorkflowValidationError(f"Branch node {node_id} requires unique handles including {', '.join(required)}.")
        elif node_type == "workflow_task" and targets and (len(targets) > 1 or handles != ["default"]):
            raise WorkflowValidationError(f"Node {node_id} supports one default edge. Add a branch node for conditional routing.")
    for node in normalized_nodes:
        if node["type"] in BRANCH_HANDLES and not outgoing[node["id"]]:
            raise WorkflowValidationError(f"Branch node {node['id']} requires outgoing edges.")
    for edge in normalized_edges:
        source_type = next(node["type"] for node in normalized_nodes if node["id"] == edge["source"])
        if source_type == "human_checkpoint" and edge["sourceHandle"] == "pending" and outgoing[edge["target"]]:
            raise WorkflowValidationError("The pending checkpoint branch must end at its next node.")
    if len(starts) != 1:
        raise WorkflowValidationError("A workflow must have exactly one start node.")
    for node_id, targets in outgoing.items():
        if types[node_id] == "trigger" and len(targets) != 1 and any(types[target] in applications.AGENTS for target in targets):
            raise WorkflowValidationError("A trigger connected to an application agent must have one default edge.")
    reachable = {starts[0]}
    for node_id in order:
        if node_id in reachable:
            reachable.update(outgoing[node_id])
    if reachable != ids:
        raise WorkflowValidationError("Every workflow node must be connected to the start node.")
    return {"name": name.strip(), "nodes": normalized_nodes, "edges": normalized_edges}


def compile_workflow(
    definition: dict[str, Any], *, tenant_id: str, run_id: str,
    retrieve: Callable[[str, str], Awaitable[list[dict[str, Any]]]],
    evaluate: Callable[[dict[str, Any], str, str], Awaitable[dict[str, Any]]],
    draft_task: Callable[[str, str, str], Awaitable[dict[str, str]]] | None = None,
    lookup_applications=None,
    previous_application_results=None,
) :
    graph = StateGraph(WorkflowState)
    by_id = {node["id"]: node for node in definition["nodes"]}
    outgoing: dict[str, list[dict[str, str]]] = defaultdict(list)
    incoming: dict[str, list[dict[str, str]]] = defaultdict(list)
    indegree = {node_id: 0 for node_id in by_id}
    for edge in definition["edges"]:
        outgoing[edge["source"]].append(edge)
        incoming[edge["target"]].append(edge)
        indegree[edge["target"]] += 1
    start = next(node_id for node_id, degree in indegree.items() if degree == 0)

    async def execute(node: dict[str, Any], state: dict[str, Any]) -> dict[str, Any]:
        kind, settings = node["type"], node["settings"]
        inputs = dict(state.get("input", {}))
        events = []
        update: dict[str, Any] = {}
        if kind in applications.AGENTS:
            previous = (previous_application_results or {}).get(node["id"])
            if previous and kind not in {"job_portal", "job_track"}:
                return {"application_agents": {node["id"]: previous}}
            _, settings_model, accepts, output_types = applications.AGENTS[kind]
            application_input = parse_application(applications.ApplicationInput, inputs.get("application", {}), "application input")
            batches = defaultdict(list)
            upstream = [edge for edge in incoming[node["id"]] if by_id[edge["source"]]["type"] in applications.AGENTS]
            if upstream:
                for edge in upstream:
                    source, handle = edge["source"], edge["sourceHandle"]
                    output_type = applications.AGENTS[by_id[source]["type"]][3][handle]
                    result = state.get("application_agents", {}).get(source, {})
                    batches[output_type].extend(applications.BATCH_MODELS[output_type].model_validate(item)
                                                for item in result.get("outputs", {}).get(handle, []))
                if not any(batches.values()):
                    return {}
            else:
                for type_name in accepts:
                    batches[type_name].extend(getattr(application_input, type_name))
            try:
                branches, details = await applications.execute(kind, settings_model.model_validate(settings),
                                                               application_input, batches, lookup_applications)
            except ValueError as exc:
                raise WorkflowValidationError(str(exc)) from exc
            outputs = {handle: [item.model_dump(mode="json") for item in items] for handle, items in branches.items()}
            update["application_agents"] = {node["id"]: {"type": kind, "label": node["label"], "outputs": outputs, **details}}
            events.append({"node": node["id"], "status": "processed",
                           "counts": {handle: len(outputs.get(handle, [])) for handle in output_types}})
        elif kind == "trigger":
            update["event"] = inputs.get("event_type", "campaign")
            events.append({"node": node["id"], "status": "accepted", "event": update["event"]})
        elif kind == "outreach":
            if inputs.get("event_type", "campaign") == "campaign":
                amount = settings.get("incentive_amount", 10)
                if not isinstance(amount, (int, float)) or isinstance(amount, bool) or not 0 < amount <= 1000:
                    raise WorkflowValidationError("The simulated incentive must be between 0 and 1000.")
                update["outreach"] = {"status": "draft_only", "provider": "linkedin-sandbox", "recipients": inputs.get("recipients", []), "message": settings.get("message", "We are inviting you to review a product. A simulated reward is available after verified review."), "simulatedReward": amount, "externalDelivery": False}
                events.append({"node": node["id"], "status": "draft_only", "externalDelivery": False})
        elif kind == "reply_router":
            event_type = inputs.get("event_type")
            route = "status_question" if event_type == "status_question" else "reply" if event_type in {"reply", "review_claim"} else "awaiting_reply"
            update["route"] = route
            events.append({"node": node["id"], "status": "routed", "route": route})
        elif kind == "policy_rag":
            query = str(inputs.get("reply_text", ""))[:4000]
            items = await retrieve(query, tenant_id) if query else []
            update["policy_sources"] = items
            events.append({"node": node["id"], "status": "retrieved", "sourceCount": len(items)})
        elif kind == "review_evaluation":
            verdict = await evaluate(inputs, json.dumps(state.get("policy_sources", []), ensure_ascii=False), tenant_id)
            update["review_evaluation"] = verdict
            events.append({"node": node["id"], "status": "evaluated", "eligible": bool(verdict.get("eligible")), "confidence": verdict.get("confidence", 0)})
        elif kind == "decision_router":
            text = str(inputs.get("reply_text", "")).lower()
            if inputs.get("event_type") == "status_question" or any(term in text for term in ("credited", "balance", "payment", "reward status")):
                update["route"] = "status_question"
            elif state.get("review_evaluation", {}).get("manual_review_required"):
                update["route"] = "manual_review"
            elif state.get("review_evaluation", {}).get("eligible"):
                update["route"] = "eligible"
            else:
                update["route"] = "clarification"
            events.append({"node": node["id"], "status": "routed", "route": update["route"]})
        elif kind == "clarification":
            update["clarification_draft"] = settings.get("message", "Thanks for the update. Please share a concise, verifiable summary of the product review so our team can check it.")
            events.append({"node": node["id"], "status": "draft_only"})
        elif kind == "approval_gate":
            approved = bool(inputs.get("human_approved", False))
            manual_review = bool(state.get("review_evaluation", {}).get("manual_review_required"))
            update["approval"] = {"status": "approved" if approved else "awaiting_human", "actor": inputs.get("approved_by") if approved else None, "basis": "manual_review" if approved and manual_review else "ai_eligible_human_approval" if approved else None, "manualReviewNote": inputs.get("manual_review_note") if approved and manual_review else None}
            update["route"] = "approved" if approved else "pending"
            events.append({"node": node["id"], "status": update["approval"]["status"]})
        elif kind == "simulated_ledger":
            if state.get("approval", {}).get("status") != "approved":
                raise WorkflowValidationError("A simulated reward cannot be recorded without human approval.")
            amount = (state.get("outreach") or {}).get("simulatedReward", settings.get("amount", 10))
            update["ledger"] = {"entryId": f"sim-{run_id}", "status": "simulated_credited", "amount": amount, "currency": "USD", "externalTransfer": False, "approvalBasis": state.get("approval", {}).get("basis")}
            events.append({"node": node["id"], "status": "simulated_credited", "amount": amount})
        elif kind == "acknowledgement":
            amount = (state.get("ledger") or {}).get("amount", 0)
            update["completion_reply_draft"] = f"Thanks for sharing your review. The human-approved simulated reward of {amount} USD is recorded in the demo ledger. No external payment was issued."
            events.append({"node": node["id"], "status": "draft_only"})
        elif kind == "approval_wait":
            update["approval_wait"] = {"status": "awaiting_human", "externalAction": False}
            events.append({"node": node["id"], "status": "awaiting_human"})
        elif kind == "balance_lookup":
            update["balance"] = state.get("ledger") or {"status": "not_credited", "amount": 0, "currency": "USD", "externalTransfer": False}
            events.append({"node": node["id"], "status": "checked", "result": update["balance"]["status"]})
        elif kind == "status_reply":
            balance = state.get("balance", {})
            update["status_reply_draft"] = (f"The simulated reward ledger shows {balance.get('status')}: {balance.get('amount', 0)} {balance.get('currency', 'USD')}. No external payment was issued." if balance else "We are checking the simulated reward ledger.")
            events.append({"node": node["id"], "status": "draft_only"})
        elif kind == "workflow_task":
            supplied = inputs.get("task_fields")
            fields = supplied if isinstance(supplied, dict) else {}
            title = str(fields.get("title", "Product Operations Analyst"))[:120]
            template = str(settings.get("template", "Prepare the next draft for human review."))[:2000]
            counts = {key: value if type(value := fields.get(key)) is int and 0 <= value <= 10000 else 0 for key in ("applications", "views")}
            artifact = template.replace("{views}", str(counts["views"])).replace("{applications}", str(counts["applications"])).replace("{title}", title)
            result = {"artifact": artifact, "source": "template"}
            if draft_task and settings.get("mode") == "assistant":
                result = await draft_task(node["label"], artifact, tenant_id)
            update["tasks"] = {**state.get("tasks", {}), node["id"]: {"label": node["label"], "status": "draft", **result}}
            events.append({"node": node["id"], "status": "draft_only"})
        elif kind == "human_checkpoint":
            choice = inputs.get("_checkpoint_choice") if inputs.get("_resume_at") == node["id"] else None
            if choice in {"approved", "revise"}:
                decision = {"node": node["id"], "choice": choice, "actor": inputs.get("approved_by"), "note": inputs.get("manual_review_note")}
                update["checkpoint_decisions"] = [*state.get("checkpoint_decisions", []), decision]
                update["checkpoint"] = {"status": "recorded", "node": node["id"], "label": node["label"]}
                update["route"] = choice
            else:
                choices = [edge["sourceHandle"] for edge in outgoing[node["id"]] if edge["sourceHandle"] in {"approved", "revise"}]
                update["checkpoint"] = {"status": "awaiting_human", "node": node["id"], "label": node["label"], "choices": choices}
                update["route"] = "pending"
            events.append({"node": node["id"], "status": update["checkpoint"]["status"], "route": update["route"]})
        elif kind == "follow_up":
            delay = settings.get("delay_seconds", 86400)
            if not isinstance(delay, int) or isinstance(delay, bool) or not 60 <= delay <= 2_592_000:
                raise WorkflowValidationError("Follow-up delay must be between 60 seconds and 30 days.")
            update["follow_up"] = {"status": "scheduled_simulation", "due_at": (datetime.now(timezone.utc) + timedelta(seconds=delay)).isoformat(), "message": settings.get("message", "Following up on our product review invitation. Reply here if you have questions."), "externalDelivery": False}
            events.append({"node": node["id"], "status": "scheduled_simulation", "externalDelivery": False})
        else:
            raise WorkflowValidationError(f"Unsupported workflow operator: {kind}.")
        update["events"] = events
        return update

    for node_id, node in by_id.items():
        async def execute_node(state, node=node):
            return await execute(node, state)
        graph.add_node(node_id, execute_node)
    def select_entry(state):
        requested = state.get("resume_at")
        return requested if requested in by_id else start
    graph.add_conditional_edges(START, select_entry, {node_id: node_id for node_id in by_id})
    branch_nodes = {node_id for node_id, node in by_id.items() if node["type"] in BRANCH_HANDLES}
    for node_id, edges in outgoing.items():
        if by_id[edges[0]["target"]]["type"] in applications.AGENTS:
            continue  # Typed nodes are scheduled once by their incoming-edge barrier below.
        if node_id in branch_nodes:
            branch_map = {edge["sourceHandle"]: edge["target"] for edge in edges}
            async def route(state, branch_map=branch_map):
                choice = state.get("route", "default")
                return choice if choice in branch_map else "default" if "default" in branch_map else END
            graph.add_conditional_edges(node_id, route, {**{key: value for key, value in branch_map.items()}, END: END})
        elif len(edges) == 1:
            graph.add_edge(node_id, edges[0]["target"])
        else:
            graph.add_edge(node_id, END)
    for node_id in by_id:
        if by_id[node_id]["type"] in applications.AGENTS and incoming[node_id]:
            sources = list(dict.fromkeys(edge["source"] for edge in incoming[node_id]))
            graph.add_edge(sources, node_id)
        if not outgoing[node_id]:
            graph.add_edge(node_id, END)
    return graph.compile()


async def run_workflow(definition: dict[str, Any], *, tenant_id: str, run_id: str, payload: dict[str, Any], retrieve, evaluate, prior_state: dict[str, Any] | None = None, draft_task=None, lookup_applications=None, resume_application=False):
    compiled = compile_workflow(definition, tenant_id=tenant_id, run_id=run_id, retrieve=retrieve, evaluate=evaluate,
                                draft_task=draft_task, lookup_applications=lookup_applications,
                                previous_application_results=(prior_state or {}).get("application_agents") if resume_application else None)
    try:
        preserved = {key: value for key, value in (prior_state or {}).items() if key in {"outreach", "ledger", "policy_sources", "review_evaluation", "follow_up", "approval", "tasks", "checkpoint", "checkpoint_decisions"}}
        if payload.get("event_type") in {"reply", "review_claim", "status_question"} and preserved.get("follow_up", {}).get("status") == "scheduled_simulation":
            preserved["follow_up"] = {**preserved["follow_up"], "status": "cancelled_after_reply", "externalDelivery": False}
        return await asyncio.wait_for(compiled.ainvoke(
            {**preserved, "input": payload, "resume_at": payload.get("_resume_at", ""), "events": [], "run_id": run_id},
            config={"recursion_limit": 45} if any(node["type"] in applications.AGENTS for node in definition["nodes"]) else None,
        ), timeout=110)
    except TimeoutError as exc:
        raise WorkflowValidationError("Workflow execution exceeded 110 seconds.") from exc
