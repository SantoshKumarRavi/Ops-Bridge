"""Optional AutoGen and Semantic Kernel comparison with no executable tools."""
import os
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

app = FastAPI(title="OpsBridge Agent Framework Lab", version="1.0.0")


class ReviewInput(BaseModel):
    scenario: str = Field(min_length=1, max_length=5000, description="Synthetic workflow scenario only")


def provider_settings() -> tuple[str, str, str, str]:
    if os.getenv("HOSTED_AGENT_FIXTURE") == "true":
        return "simulated", "synthetic-fixture", "gpt-4o-mini", "http://127.0.0.1:8181/v1"
    if key := os.getenv('OPENROUTER_API_KEY', '').strip():
        model = os.getenv('OPENROUTER_MODEL', '').strip() or 'liquid/lfm-3-1.7b:free'
        return 'openrouter', key, model, 'https://openrouter.ai/api/v1'
    if key := os.getenv('OPENAI_API_KEY', '').strip():
        return 'openai', key, os.getenv('OPENAI_MODEL', 'gpt-4o-mini'), 'https://api.openai.com/v1'
    raise HTTPException(503, 'Set OPENROUTER_API_KEY or OPENAI_API_KEY to run the agent framework lab.')


def provider_unavailable(framework: str, provider: str) -> JSONResponse:
    return JSONResponse(status_code=503, content={
        'framework': framework,
        'provider': provider,
        'status': 'provider_unavailable',
        'summary': 'The configured model provider did not complete this request. A human must review the scenario.',
        'humanDecisionRequired': True,
        'toolsExecuted': False,
    })


@app.get("/health")
async def health():
    return {"status": "ok", "service": "agent-framework-lab", "sideEffects": False}


@app.post("/lab/v1/autogen/review")
async def autogen_review(request: ReviewInput):
    provider, key, model, base_url = provider_settings()
    from autogen_agentchat.agents import AssistantAgent
    from autogen_ext.models.openai import OpenAIChatCompletionClient

    model_options = {}
    if provider == 'openrouter':
        model_options['model_info'] = {
            'vision': False, 'function_calling': False, 'json_output': False,
            'family': 'unknown', 'structured_output': False, 'multiple_system_messages': True,
        }
    client = OpenAIChatCompletionClient(model=model, api_key=key, base_url=base_url,
                                        max_tokens=1600, timeout=30, max_retries=0, **model_options)
    researcher = AssistantAgent(
        "evidence_analyst", client,
        system_message="Analyze this synthetic workflow scenario. List only stated facts, unknowns, and a safe next step. Do not make employment or regulatory decisions.",
    )
    reviewer = AssistantAgent(
        "human_review_planner", client,
        system_message="Review the analyst notes for unsupported assumptions. Return risks, evidence a person should inspect, and a suggested human review route. Do not execute tools or decide eligibility.",
    )
    try:
        analysis = await researcher.run(task=request.scenario)
        notes = str(analysis.messages[-1].content)
        review = await reviewer.run(task=f"Scenario: {request.scenario}\nAnalyst notes: {notes}")
        return {"framework": "autogen-agentchat", "provider": provider, "analysis": notes, "review": str(review.messages[-1].content), "humanDecisionRequired": True, "toolsExecuted": False}
    except Exception:
        return provider_unavailable('autogen-agentchat', provider)
    finally:
        await client.close()


@app.post("/lab/v1/semantic-kernel/review")
async def semantic_kernel_review(request: ReviewInput):
    provider, key, model, base_url = provider_settings()
    from openai import AsyncOpenAI
    from semantic_kernel.agents import ChatCompletionAgent
    from semantic_kernel.connectors.ai.open_ai import OpenAIChatCompletion

    try:
        async with AsyncOpenAI(api_key=key, base_url=base_url, timeout=30, max_retries=0) as client:
            service = OpenAIChatCompletion(ai_model_id=model, async_client=client)
            agent = ChatCompletionAgent(
                service=service,
                name="OpsBridgeWorkflowAssistant",
                instructions="Summarize this synthetic operations scenario. Separate facts from unknowns, identify policy evidence a reviewer should inspect, and recommend a human-owned next step. Never make a hiring, KYC, medical, or regulatory decision. Never execute external actions.",
            )
            response = await agent.get_response(messages=request.scenario)
        return {"framework": "semantic-kernel", "provider": provider, "summary": str(response.content), "humanDecisionRequired": True, "toolsExecuted": False}
    except Exception:
        return provider_unavailable('semantic-kernel', provider)
