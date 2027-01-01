"""Modular AI Requirement Analysis Engine.

Pipeline:
1. Text & document preprocessing
2. Requirement extraction
3. Classification (Objective, Functional, Non-functional, Constraint, Deliverable)
4. Ambiguity detection
5. Missing information detection
6. Conflict identification
7. Clarification question generation
8. Structured JSON validation (Pydantic)

If LLM_API_KEY is configured, calls an OpenAI-compatible chat completions endpoint.
Otherwise runs clearly labelled Demonstration Mode (rule-based analysis).
"""
import json
import os
import re
import urllib.request
from typing import Literal
from pydantic import BaseModel, Field

Category = Literal[
    "Objective",
    "Functional",
    "Non-functional",
    "Constraint",
    "Deliverable",
    "Missing",
    "Ambiguous",
    "Conflict",
]
Confidence = Literal["High", "Medium", "Low"]


class ExtractedRequirement(BaseModel):
    cat: Category
    text: str = Field(min_length=2, max_length=2000)
    why: str = Field("", max_length=2000)
    q: str = Field("", max_length=1000)
    src: str = Field("", max_length=4000)
    conf: Confidence = "Medium"


class KeywordHit(BaseModel):
    term: str
    category: str
    reason: str


class PipelineStage(BaseModel):
    stage: str
    status: str
    detail: str


class AnalysisResult(BaseModel):
    mode: str
    mode_label: str
    summary: str
    requirements: list[ExtractedRequirement]
    keywords: list[KeywordHit]
    pipeline: list[PipelineStage]


RULES: list[tuple[str, Category, str, str, str, Confidence]] = [
    (
        r"\b(e-?commerce|online (store|shop|shopping(?:\s+(?:platform|site|store))?)|marketplace)\b",
        "Objective",
        "Sell products or services online",
        "Identified commerce objective from client description.",
        "Is online ordering/sales the primary business objective, and will there be single or multiple vendors?",
        "High",
    ),
    (
        r"\b(saas|subscription|recurring billing|b2b platform)\b",
        "Objective",
        "Deliver a subscription-based software platform",
        "Matched SaaS or subscription platform wording.",
        "What pricing tiers, trial periods, or billing intervals are required?",
        "High",
    ),
    (
        r"\b(product|catalog(?:ue)?|inventory|sku)\b",
        "Functional",
        "Product catalogue management",
        "Referenced products or catalogue functionality.",
        "Approximately how many products/SKUs will launch, and who will manage updates?",
        "Medium",
    ),
    (
        r"\b(payment|checkout|stripe|paypal|razorpay|billing|invoice)\b",
        "Functional",
        "Payment & checkout integration",
        "Matched payment or checkout keywords.",
        "Which payment gateway(s), currencies, and refund workflows must be supported?",
        "High",
    ),
    (
        r"\b(shopping\s+cart|cart|basket|wishlist)\b",
        "Functional",
        "Shopping cart & basket management",
        "Referenced cart or basket functionality.",
        "Should carts persist across sessions/devices and support promo codes or saved items?",
        "High",
    ),
    (
        r"\b(login|auth(?:entication)?|sign.?up|sign.?in|sso|oauth|(?:user|customer|member)\s+accounts?|accounts?|role)\b",
        "Functional",
        "User authentication & account management",
        "Detected authentication or account-related phrasing.",
        "Which authentication methods (email/password, SSO, MFA) and user roles are needed?",
        "Medium",
    ),
    (
        r"\b(admin|dashboard|back.?office|panel|analytics|report(?:s|ing)?)\b",
        "Functional",
        "Admin dashboard & reporting",
        "Matched dashboard, admin, or reporting terms.",
        "Which metrics, filters, and export formats must administrators access?",
        "Medium",
    ),
    (
        r"\b(search|filter|sort|recommendation)\b",
        "Functional",
        "Search and filtering capabilities",
        "Detected discovery/search wording.",
        "What fields must be searchable, and are typo tolerance or saved filters needed?",
        "Medium",
    ),
    (
        r"\b(notification|email|sms|push|alert|webhook)\b",
        "Functional",
        "Notification & alerting workflow",
        "Detected communication or notification requirements.",
        "Which events trigger notifications, and which channels (in-app, email, SMS) are required?",
        "Medium",
    ),
    (
        r"\b(upload|document|pdf|docx|attachment|file)\b",
        "Functional",
        "Document upload & file handling",
        "Matched file or document management terms.",
        "What file types, maximum sizes, and retention policies apply?",
        "Medium",
    ),
    (
        r"\b(api|integration|crm|erp|sap|salesforce|third.?party|sync)\b",
        "Functional",
        "Third-party API / system integration",
        "Matched integration or external system keywords.",
        "Which external systems need integration, and are API docs/sandbox credentials available?",
        "Medium",
    ),
    (
        r"\b(mobile|android|ios|react native|flutter|responsive|tablet)\b",
        "Constraint",
        "Mobile / responsive platform support",
        "Mentioned mobile or multi-device support.",
        "Do you need responsive web only, or native iOS and Android applications?",
        "Medium",
    ),
    (
        r"\b(secur(?:e|ity)|gdpr|hipaa|soc ?2|pci|encrypt|compliance|audit)\b",
        "Non-functional",
        "Security & compliance requirements",
        "Referenced security, encryption, or compliance obligations.",
        "Which specific regulatory standards (e.g., GDPR, PCI-DSS, SOC 2) must the solution satisfy?",
        "High",
    ),
    (
        r"\b(offline|offline.?first|without internet|synchroni[sz](?:e|ation|ing)|sync\s+data)\b",
        "Functional",
        "Offline mode & data synchronisation",
        "Detected offline access or deferred synchronisation requirement.",
        "Which data must be available offline, and how should sync conflicts be resolved when connectivity returns?",
        "High",
    ),
    (
        r"\b(\d[\d,]*\s*(?:\+\s*)?(?:concurrent\s+|active\s+)?users?)\b",
        "Non-functional",
        "User capacity & scalability target",
        "Detected explicit user volume target.",
        "Is this total registered users or peak concurrent users, and what response latency target applies?",
        "High",
    ),
    (
        r"\b(uptime|availability|backup|disaster recovery|sla|reliability)\b",
        "Non-functional",
        "Reliability, uptime & recovery targets",
        "Referenced availability or backup needs.",
        "What target uptime SLA (e.g., 99.9%) and recovery objectives are required?",
        "Medium",
    ),
    (
        r"\b(accessible|accessibility|wcag|a11y|multilingual|i18n|locali[sz]ation)\b",
        "Non-functional",
        "Accessibility & localisation support",
        "Mentioned accessibility or multi-language requirements.",
        "Which WCAG level or languages/locales must be supported at launch?",
        "Medium",
    ),
    (
        r"\b(modern|beautiful|clean|sleek|intuitive|user.?friendly|easy|simple|nice|premium)\b",
        "Ambiguous",
        "Subjective design or usability wording",
        "Qualitative aesthetic term lacks objective acceptance criteria.",
        "Can you share 2–3 reference products or measurable usability criteria?",
        "Low",
    ),
    (
        r"\b(fast|quick|rapid|scalable|high.?performance|real.?time|instant|seamless)\b",
        "Ambiguous",
        "Unquantified performance or scalability goal",
        "Performance claim has no measurable latency or concurrency target.",
        "What page load time, response latency (e.g., <300ms), and concurrent user count must be supported?",
        "Low",
    ),
    (
        r"\b(etc\.?|and so on|tbd|maybe|possibly|later|as needed|flexible)\b",
        "Ambiguous",
        "Open-ended scope wording",
        "Contains vague qualifier that leaves scope unbounded.",
        "Which exact features are in scope for v1 vs. deferred to a later phase?",
        "Low",
    ),
]


def _split_sentences(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?\n])\s+|\n+", text) if p.strip()]
    return parts or ([text.strip()] if text.strip() else [])


def _demo_analyse(
    name: str,
    desc: str,
    obj: str = "",
    aud: str = "",
    deliv: str = "",
    date: str = "",
    budget: str = "",
    links: str = "",
    notes: str = "",
    doc_texts: list[tuple[str, str]] | None = None,
) -> AnalysisResult:
    doc_texts = doc_texts or []
    combined_sections = [
        ("Description", desc),
        ("Objective", obj),
        ("Deliverables", deliv),
        ("Notes", notes),
    ]
    for doc_name, doc_body in doc_texts:
        if doc_body.strip():
            combined_sections.append((f"Document: {doc_name}", doc_body[:4000]))

    full_text = "\n".join(body for _, body in combined_sections if body.strip())
    sentences = _split_sentences(full_text)

    reqs: list[ExtractedRequirement] = []
    keywords: list[KeywordHit] = []
    seen_titles: set[str] = set()
    seen_terms: set[str] = set()

    for pattern, cat, title, why, q, conf in RULES:
        regex = re.compile(pattern, re.IGNORECASE)
        matched_sentence = next((s for s in sentences if regex.search(s)), None)
        if matched_sentence:
            m = regex.search(matched_sentence)
            term = m.group(0) if m else title
            if title not in seen_titles:
                seen_titles.add(title)
                reqs.append(
                    ExtractedRequirement(
                        cat=cat,
                        text=title,
                        why=f"{why} Matched “{term}”.",
                        q=q,
                        src=matched_sentence[:360],
                        conf=conf,
                    )
                )
            key = term.lower()
            if key not in seen_terms:
                seen_terms.add(key)
                keywords.append(KeywordHit(term=term, category=cat, reason=why))

    # Structured field checks (present -> Constraint/Deliverable, absent -> Missing)
    field_checks = [
        (obj, "Objective", "Business objective", "What measurable business outcome defines success for this project?"),
        (aud, "Constraint", "Target audience", "Who are the primary end users and secondary stakeholders?"),
        (deliv, "Deliverable", "Expected deliverables", "Which concrete outputs must be delivered (web app, docs, source code, training)?"),
        (date, "Constraint", "Expected completion date", "What is your target launch or milestone completion date?"),
        (budget, "Constraint", "Budget range", "What approximate budget or effort envelope is allocated?"),
    ]
    for value, present_cat, label, question in field_checks:
        if value and value.strip():
            reqs.append(
                ExtractedRequirement(
                    cat=present_cat,
                    text=f"{label}: {value.strip()[:160]}",
                    why="Provided directly in the project brief form.",
                    q="",
                    src=value.strip()[:300],
                    conf="High",
                )
            )
        else:
            reqs.append(
                ExtractedRequirement(
                    cat="Missing",
                    text=f"{label} not specified",
                    why=f"The '{label}' field is empty and is needed before development estimation.",
                    q=question,
                    src="Missing from project brief fields.",
                    conf="High",
                )
            )

    # Heuristic implicit gaps for e-commerce / web apps
    lower = full_text.lower()
    if ("e-commerce" in lower or "ecommerce" in lower or "online store" in lower) and not re.search(
        r"\b(login|auth|account|sign.?up|guest)\b", lower
    ):
        reqs.append(
            ExtractedRequirement(
                cat="Missing",
                text="Customer authentication / checkout mode not specified",
                why="E-commerce builds typically require deciding between guest checkout and registered user accounts.",
                q="Should customers be able to check out as guests, create accounts, or both?",
                src="Inferred gap from e-commerce context (needs human confirmation).",
                conf="Medium",
            )
        )
    if ("e-commerce" in lower or "online store" in lower) and not re.search(
        r"\b(product|catalog|inventory|sku)\b", lower
    ):
        reqs.append(
            ExtractedRequirement(
                cat="Missing",
                text="Product catalogue & inventory scope not described",
                why="An online store needs catalogue structure, variants, and inventory rules defined.",
                q="How many products, categories, and variants will you manage at launch?",
                src="Inferred gap from e-commerce context (needs human confirmation).",
                conf="Medium",
            )
        )

    # Conflict detection heuristics
    if re.search(r"\b(no|without)\s+(login|account|sign.?up|auth)", lower) and re.search(
        r"\b(order history|saved cart|user profile|member dashboard|account page)\b", lower
    ):
        reqs.append(
            ExtractedRequirement(
                cat="Conflict",
                text="Authentication appears both excluded and required",
                why="Description excludes logins/accounts while also referencing account-dependent features.",
                q="Should users authenticate to access order history/saved data, or should those features be removed?",
                src=full_text[:360],
                conf="Medium",
            )
        )
    if re.search(r"\b(offline|no internet)\b", lower) and re.search(
        r"\b(real.?time|live sync|instant cloud)\b", lower
    ):
        reqs.append(
            ExtractedRequirement(
                cat="Conflict",
                text="Offline-only constraint conflicts with real-time sync",
                why="Offline operation and continuous real-time synchronisation need an explicit conflict-resolution strategy.",
                q="Should changes queue offline and sync later, or is network connectivity required?",
                src=full_text[:360],
                conf="Medium",
            )
        )
    if re.search(r"\b(low.?budget|minimal cost|cheap|free tier)\b", lower) and re.search(
        r"\b(custom ai|enterprise|multi.?region|hipaa|soc ?2|native ios and android)\b", lower
    ):
        reqs.append(
            ExtractedRequirement(
                cat="Conflict",
                text="Budget expectations may conflict with enterprise/complex scope",
                why="High-complexity capabilities were mentioned alongside tight cost constraints.",
                q="Which capabilities are mandatory for v1 if budget limits require phased delivery?",
                src=full_text[:360],
                conf="Medium",
            )
        )

    counts: dict[str, int] = {}
    for r in reqs:
        counts[r.cat] = counts.get(r.cat, 0) + 1

    ambiguous_n = counts.get("Ambiguous", 0)
    missing_n = counts.get("Missing", 0)
    conflict_n = counts.get("Conflict", 0)
    extracted_n = len(reqs) - missing_n - ambiguous_n - conflict_n
    doc_note = f" and {len(doc_texts)} supporting document(s)" if doc_texts else ""

    summary = (
        f"Demo rule-based analysis scanned {len(full_text.split())} words{doc_note} for “{name}”: "
        f"{extracted_n} requirement(s) extracted, {missing_n} missing item(s), "
        f"{ambiguous_n} ambiguous statement(s), and {conflict_n} potential conflict(s). "
        "All items remain unconfirmed until reviewed by a human."
    )

    pipeline = [
        PipelineStage(stage="Text & Document Preprocessing", status="completed", detail=f"{len(sentences)} sentence(s), {len(doc_texts)} document(s)"),
        PipelineStage(stage="Requirement Extraction", status="completed", detail=f"{extracted_n} candidate requirement(s)"),
        PipelineStage(stage="Classification", status="completed", detail=", ".join(f"{k}: {v}" for k, v in counts.items()) or "None"),
        PipelineStage(stage="Ambiguity Detection", status="completed", detail=f"{ambiguous_n} vague wording flag(s)"),
        PipelineStage(stage="Missing Information Detection", status="completed", detail=f"{missing_n} gap(s) flagged"),
        PipelineStage(stage="Conflict Identification", status="completed", detail=f"{conflict_n} potential conflict(s)"),
        PipelineStage(stage="Clarification Generation", status="completed", detail=f"{sum(1 for r in reqs if r.q)} follow-up question(s)"),
        PipelineStage(stage="Structured JSON Validation", status="completed", detail="Validated via Pydantic AnalysisResult schema"),
    ]

    return AnalysisResult(
        mode="demo-rule-engine",
        mode_label="Demonstration Mode · Rule-Based Analysis (no LLM API key configured)",
        summary=summary,
        requirements=reqs,
        keywords=keywords,
        pipeline=pipeline,
    )


def _llm_analyse(payload: dict) -> AnalysisResult | None:
    api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")
    if not api_key:
        return None
    base_url = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.getenv("LLM_MODEL", "gpt-4o-mini")

    system_prompt = (
        "You are BriefReady's requirements analyst. Analyse the project request and supporting document excerpts. "
        "Return strict JSON matching this schema: "
        '{"summary": str, "requirements": [{"cat": "Objective|Functional|Non-functional|Constraint|Deliverable|Missing|Ambiguous|Conflict", '
        '"text": str, "why": str, "q": str, "src": str, "conf": "High|Medium|Low"}], '
        '"keywords": [{"term": str, "category": str, "reason": str}]}. '
        "Never assume missing facts are confirmed. Always cite source sentences in src."
    )
    body = json.dumps(
        {
            "model": model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps(payload)},
            ],
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    content = data["choices"][0]["message"]["content"]
    parsed = json.loads(content)
    reqs = [ExtractedRequirement(**r) for r in parsed.get("requirements", [])[:60]]
    keywords = [KeywordHit(**k) for k in parsed.get("keywords", [])[:30]]
    pipeline = [
        PipelineStage(stage="Text & Document Preprocessing", status="completed", detail="Prepared request and document excerpts"),
        PipelineStage(stage="LLM Extraction & Classification", status="completed", detail=f"Model {model} returned {len(reqs)} item(s)"),
        PipelineStage(stage="Structured JSON Validation", status="completed", detail="Validated via Pydantic AnalysisResult schema"),
    ]
    return AnalysisResult(
        mode="llm",
        mode_label=f"Live LLM Analysis ({model})",
        summary=str(parsed.get("summary", "Analysis complete."))[:1000],
        requirements=reqs,
        keywords=keywords,
        pipeline=pipeline,
    )


def analyse_project(
    name: str,
    desc: str,
    obj: str = "",
    aud: str = "",
    deliv: str = "",
    date: str = "",
    budget: str = "",
    links: str = "",
    notes: str = "",
    doc_texts: list[tuple[str, str]] | None = None,
) -> AnalysisResult:
    payload = {
        "name": name,
        "description": desc,
        "objective": obj,
        "audience": aud,
        "deliverables": deliv,
        "target_date": date,
        "budget": budget,
        "links": links,
        "notes": notes,
        "documents": [{"filename": n, "excerpt": t[:2500]} for n, t in (doc_texts or []) if t.strip()],
    }
    try:
        llm_res = _llm_analyse(payload)
        if llm_res is not None:
            return llm_res
    except Exception:
        # Gracefully fall back to clearly labelled demo engine with error notice
        fallback = _demo_analyse(name, desc, obj, aud, deliv, date, budget, links, notes, doc_texts)
        fallback.mode_label = "Demonstration Mode · Rule-Based Fallback (LLM call failed)"
        return fallback
    return _demo_analyse(name, desc, obj, aud, deliv, date, budget, links, notes, doc_texts)
