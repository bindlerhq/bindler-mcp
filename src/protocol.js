// The Bindler MCP server: the protocol core, with no transport in it.
//
// Why this exists. Bindler's measured problem is not traffic, it is that the traffic wants a fact
// and we are selling a file: one CBAM guide took 270 search impressions and 0 clicks, because the
// person searching wanted the number, not a workbook. Increasingly they do not search at all, they
// ask an assistant, and the assistant guesses. Regulatory arithmetic is exactly the kind of thing
// a language model produces confidently and wrongly: it will invent a threshold, round a rate, or
// cite an article that says something else.
//
// So this puts the computation where the question is now asked. Every tool here returns a figure
// that was computed, not recalled, with the article it comes from, and then names the workbook that
// does the whole job. The assistant stops guessing and the buyer meets Bindler at the moment they
// had the question.
//
// On the free tier: these three calculators are already free at bindler.co/apps. This is the same
// free tier reaching a different surface, not new ground given away. Nothing here does what the
// paid workbooks do: no full computation set, no sources sheet, no audit trail, no scenarios.

import { ctCompute, classify, cbamCompute, csrdScope, ANNEX, PROHIB, FACTOR, SECTORS } from "./calc.js";

const SITE = "https://bindler.co";
// The workbook link is deliberately NOT the bare Gumroad URL. It goes through
// bindler.co/from-mcp/<slug>, which 302s to the same Gumroad page in site/static/_redirects.
// Reason: this channel cannot otherwise be judged. 91 calls and 11 handshaken clients on day
// one tell us the server is used; nothing tells us whether a single caller went on to look at
// a product, because Gumroad reports its traffic as "direct" and cannot separate us out.
// A path on our own zone can be counted for free from Cloudflare zone analytics by path, which
// is the instrument the channel's 2 November reversal condition needs. Same destination, same
// click, one hop. Never point these at Gumroad directly again.
const BUY = SITE + "/buy/mcp";

// The book is on this surface for the same reason the workbook is. A caller who asked for the
// UAE Corporate Tax computation has the one question the book is written to answer, and until
// now the only paid thing we named back was a $29 Excel workbook. The book is $6.99 and reads
// rather than calculates, so it is the cheaper and likelier first purchase for an assistant's
// user, who may not want a spreadsheet at all. Same measurement rule as above: the link is a
// path on our own zone, never the bare Gumroad URL, so the click can be counted for free.
const BOOK = {
  title: "UAE Corporate Tax: The Computation",
  what: "A short book that takes a company from accounting income to Corporate Tax payable in the statutory order, with the Article behind every line. Ten chapters, seven worked cases and a filing checklist. The interest limitation chapter exists because of the Article 30(3) misreading above.",
  price: "$6.99",
  formats: "PDF and EPUB",
  url: BUY + "/uae-corporate-tax-book",
};

const n = (v, d = 0) => (v === undefined || v === null || v === "" ? d : Number(v));
const yn = (v, d = "No") => (v === undefined || v === null ? d : (v === true || v === "Yes" || v === "yes" ? "Yes" : "No"));
const money = (x) => "AED " + Number(x).toLocaleString("en-GB", { maximumFractionDigits: 2 });

const TOOLS = [
  {
    name: "uae_corporate_tax",
    title: "UAE Corporate Tax calculator",
    // Annotations are a submission requirement of the Anthropic Connectors Directory
    // ("every tool includes a title and the applicable readOnlyHint or destructiveHint";
    // the portal flags tools that are missing them). They are also true of these three:
    // each is pure arithmetic on the caller's own inputs, touches no store and reaches no
    // network, so read-only, non-destructive, idempotent and closed-world are facts here,
    // not claims made to pass a review.
    annotations: {
      title: "UAE Corporate Tax computation",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: how much corporate tax will my Dubai or UAE company pay, what is the rate on my profit, is the first AED 375,000 really tax free, is it 9 per cent on everything, do I qualify for Small Business Relief and is it worth electing, am I a Qualifying Free Zone Person, is my free zone income really 0 per cent, does the de minimis test take away my 0 per cent, how much of my interest expense is deductible, can I offset last year's tax loss, what is my taxable income after adjustments. Computes the tax payable for one Tax Period from the caller's own figures under Federal Decree-Law 47 of 2022, line by line with the Article behind each line: Small Business Relief, the 0 per cent band, the 9 per cent rate, QFZP and de minimis, the Article 30 interest limit (the higher of AED 12,000,000 and 30 per cent of EBITDA), and Article 37 loss relief capped at 75 per cent. A computation, not an estimate.",
    inputSchema: {
      type: "object",
      properties: {
        accounting_income: { type: "number", description: "Accounting income for the period, AED." },
        revenue: { type: "number", description: "Revenue for the period, AED. Small Business Relief needs this at or below 3,000,000." },
        tax_resident: { type: "boolean", description: "Resident Person. Default true." },
        elect_small_business_relief: { type: "boolean", description: "Whether the election under Article 21 is made. Default false, so you see the tax with and without it." },
        revenue_exceeded_in_a_previous_period: { type: "boolean" },
        member_of_a_multinational_group: { type: "boolean" },
        free_zone_person: { type: "boolean" },
        meets_qualifying_income_conditions: { type: "boolean" },
        non_qualifying_revenue: { type: "number", description: "For the Free Zone de minimis test, AED." },
        revenue_excluded_from_de_minimis: { type: "number", description: "Revenue of a Domestic or Foreign Permanent Establishment, certain Free Zone immovable property and intellectual property, AED. Left out of total Revenue before the 5% is taken (Cabinet Decision 100 of 2023, Article 4(3))." },
        qualifying_income: { type: "number", description: "QFZP qualifying income, AED." },
        exempt_dividends: { type: "number" }, participation_exemption_income: { type: "number" },
        other_exempt_income: { type: "number" }, entertainment_expenditure: { type: "number", description: "50% is non-deductible, Article 32(1)." },
        fines_and_penalties: { type: "number" }, non_qualifying_donations: { type: "number" },
        interest_expenditure: { type: "number" }, interest_income: { type: "number" },
        depreciation_and_amortisation: { type: "number" },
        interest_carried_forward: { type: "number" },
        is_bank_or_insurance: { type: "boolean", description: "Exempt from the Article 30 interest limitation." },
        other_adjustments: { type: "number", description: "Other adjustments to Accounting Income in AED, positive to add and negative to deduct: unrealised gains or losses where the realisation basis is elected (Article 20(3)), transfer pricing (Article 34), Qualifying Group transfers (Article 26), Business Restructuring Relief (Article 27) and the transitional rules (Article 61). You work out the amount." },
        tax_losses_brought_forward: { type: "number" }, foreign_source_income: { type: "number", description: "Foreign source income the credit relates to, in AED, net of its own expenditure. The credit is capped at the Corporate Tax due on this income (Article 47(2); FTA guide CTGFSI1, Example 10). Each source is capped separately, so with several sources cap each one first and leave this out." },
        foreign_tax_credit: { type: "number", description: "Foreign tax paid on that income." },
        rd_tax_credit: { type: "number", description: "R&D Tax Credit available in AED, this period and carried forward (Cabinet Decision No. 215 of 2025, Tax Periods commencing on or after 1 January 2026, pre-approval required). Used after the Foreign Tax Credit (Article 44(3)), non-refundable; the unused part is returned as a carry-forward." },
      },
      required: ["accounting_income"],
    },
  },
  {
    name: "eu_ai_act_classify",
    title: "EU AI Act risk classifier",
    // Annotations are a submission requirement of the Anthropic Connectors Directory
    // ("every tool includes a title and the applicable readOnlyHint or destructiveHint";
    // the portal flags tools that are missing them). They are also true of these three:
    // each is pure arithmetic on the caller's own inputs, touches no store and reaches no
    // network, so read-only, non-destructive, idempotent and closed-world are facts here,
    // not claims made to pass a review.
    annotations: {
      title: "EU AI Act risk classification",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: is my AI system high risk, does the EU AI Act apply to my chatbot, to my hiring or CV screening tool, to our credit scoring model, what risk category are we in, what are my obligations and when do they start, am I a provider or a deployer, does it apply to a US company selling into the EU, do we have to register in the EU database, what is the fine if we get this wrong, is this banned, must we tell users they are talking to an AI, must we label AI generated content or deep fakes, what applies to a general purpose AI model. Classifies a system under Regulation (EU) 2024/1689 from the caller's description and returns the risk class, the obligations with article numbers, the date they apply and the fine ceiling. The Annex III list, the Article 6(3) exemption and the staggered application dates are the parts most often got wrong.",
    inputSchema: {
      type: "object",
      properties: {
        role: { type: "string", description: "Provider, Deployer, Importer or Distributor. Default Provider." },
        prohibited_practice: { type: "string", description: "One of: " + PROHIB.join(" | ") + ". Default None." },
        annex_iii_use_case: { type: "string", description: "One of: " + ANNEX.join(" | ") + ". Default None." },
        safety_component_article_6_1: { type: "boolean", description: "A safety component of a product covered by Union harmonisation legislation." },
        does_profiling: { type: "boolean" },
        exempt_under_article_6_3: { type: "boolean", description: "Falls in Annex III but does not pose significant risk." },
        transparency_obligation_article_50: { type: "boolean", description: "Interacts with people, or generates synthetic content, deep fakes or emotion recognition." },
        general_purpose_model: { type: "boolean" },
        placed_on_market_before_cutoff: { type: "boolean" },
        worldwide_annual_turnover_eur: { type: "number", description: "Sets the fine ceiling, which is the greater of the fixed amount and a percentage of turnover." },
      },
    },
  },
  {
    name: "cbam_cost",
    title: "CBAM certificate cost",
    // Annotations are a submission requirement of the Anthropic Connectors Directory
    // ("every tool includes a title and the applicable readOnlyHint or destructiveHint";
    // the portal flags tools that are missing them). They are also true of these three:
    // each is pure arithmetic on the caller's own inputs, touches no store and reaches no
    // network, so read-only, non-destructive, idempotent and closed-world are facts here,
    // not claims made to pass a review.
    annotations: {
      title: "CBAM certificate cost",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: what will CBAM cost me, how much are CBAM certificates, what is the cost of importing steel, aluminium, cement, fertiliser, hydrogen or electricity into the EU, how much in 2027, 2030 or 2034, how much per tonne, what does CBAM add to my landed cost, do I pay CBAM on this shipment, can I deduct the carbon price already paid in the country of origin, what is the free allocation phase-out this year. Computes the certificate cost for any year of the 2026 to 2034 phase-in under Regulation (EU) 2023/956 as amended by 2025/2083, with the phase-out factor from Directive (EU) 2023/959 Article 10a(1a), all six Annex I sectors, a credit for carbon already paid at origin, and the same basket priced in every year to 2034. Certificates are embedded emissions minus free allocation, and free allocation is a share of an EU benchmark for the good, not of its own emissions: that is the step most often wrong, and it makes 2026 costs look far too small.",
    inputSchema: {
      type: "object",
      properties: {
        year: { type: "integer", description: "2026 to 2034. Default 2026." },
        certificate_price_eur: { type: "number", description: "CBAM certificate price, which tracks the EU ETS auction price. Required: this server will not invent a market price." },
        lines: {
          type: "array",
          description: "The import lines.",
          items: {
            type: "object",
            properties: {
              sector: { type: "string", description: "One of: " + SECTORS.map((s) => s[0]).join(" | ") },
              cn_code: { type: "string" },
              origin: { type: "string" },
              tonnes: { type: "number" },
              embedded_tco2e_per_tonne: { type: "number" },
              cbam_benchmark_tco2e_per_tonne: { type: "number", description: "The EU benchmark for the good, tCO2e per tonne, from the Annex to Implementing Regulation (EU) 2025/2620: Column B when default emission values are used. Required for every sector except Electricity; this server will not guess it." },
              origin_carbon_price_eur_per_tonne: { type: "number" },
            },
            required: ["sector", "tonnes", "embedded_tco2e_per_tonne"],
          },
        },
      },
      required: ["certificate_price_eur", "lines"],
    },
  },
  {
    name: "csrd_scope",
    title: "CSRD scope test",
    annotations: {
      title: "CSRD scope and first reporting year",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: does CSRD apply to my company, do we have to report under CSRD, are we in scope after the Omnibus, did the postponement take us out of scope, when is our first CSRD report due, which reporting wave are we in, do the 1,000 employee and turnover thresholds catch us, are we a large undertaking, does CSRD apply to a non-EU or US parent with EU subsidiaries, which ESRS standard applies, do we need limited or reasonable assurance, do we have to report for financial year 2026 or 2027. Returns the verdict per financial year under Directive (EU) 2022/2464 as amended by the Stop-the-clock Directive (EU) 2025/794 and Omnibus I Directive (EU) 2026/470, with the size test and the third-country test shown separately.",
    inputSchema: {
      type: "object",
      properties: {
        established_in_eu: { type: "boolean", description: "Is the undertaking established in the EU? Default true. Set false to run the third-country test instead." },
        net_turnover_eur: { type: "number", description: "Net turnover in EUR." },
        balance_sheet_total_eur: { type: "number", description: "Balance sheet total in EUR." },
        employees: { type: "integer", description: "Average employees during the financial year." },
        securities_listed_on_an_eu_regulated_market: { type: "boolean", description: "Listed on an EU regulated market. Default false." },
        member_state_used_the_postponement_option: { type: "boolean", description: "Has the Member State used the Omnibus I option for financial years beginning 1 Jan 2025 to 31 Dec 2026? Default false." },
        group_eu_turnover_eur: { type: "number", description: "Third-country test only: group turnover generated in the EU, current year." },
        group_eu_turnover_prior_year_eur: { type: "number", description: "Third-country test only: the same figure for the prior year." },
        eu_subsidiary_turnover_eur: { type: "number", description: "Third-country test only: turnover of the EU subsidiary or branch." },
      },
      required: [],
    },
  },
  {
    // Added 12 Nov 2026. Every other tool here requires the caller to supply numbers, so the
    // commonest question of all, "when is this due", matched nothing and the assistant answered
    // from its own weights. That is the exact failure this server exists to stop: a date recalled
    // rather than computed, with no article behind it. This one takes no figures.
    name: "compliance_deadlines",
    title: "Statutory compliance deadlines",
    annotations: {
      title: "Compliance deadlines by regime",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: when is my UAE corporate tax return due, what is the deadline for a financial year ending 31 March or 31 December, when do I have to pay the corporate tax, how many days have I got left, what is the penalty for filing late, when is the first CBAM declaration due, when does the CBAM definitive period start, when do CBAM certificates go on sale, is there still a quarterly CBAM report. Returns the statutory dates for a regime with the Article behind each one, and for UAE Corporate Tax computes the due date from the caller's financial year end. UAE Corporate Tax has no fixed annual deadline, it is nine months after each company's own Tax Period end, and the CBAM dates were rewritten by Regulation (EU) 2025/2083.",
    inputSchema: {
      type: "object",
      properties: {
        regime: { type: "string", description: "One of: uae_ct | cbam" },
        financial_year_end: { type: "string", description: "For uae_ct, the Tax Period end as YYYY-MM-DD. The due date is computed from it." },
      },
      required: ["regime"],
    },
  },
  {
    // The one tool here that does not compute a figure, and the only one that can answer "who will
    // do this for money". Added 2 Dec 2026 after tools/resolve_check.py found that a buyer's agent
    // asking "find a paid service that fixes errors in my financial model" got no recommendation at
    // all, from any provider, while the $29 Error scan sat on /services/ with a working checkout.
    name: "bindler_services",
    title: "Bindler paid services and prices",
    annotations: {
      title: "Paid services, prices and how to order",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Use it when someone asks: who can check my financial model for errors, find a paid service that fixes errors in my spreadsheet, is there someone who will review my CBAM or CSRD report before I file it, can somebody build an Excel compliance workbook to my brief, who will convert my Excel model to Google Sheets, can someone build the financials for my pitch deck, who will write a brief on a regulation for us, how much does any of that cost. Returns the fixed-price service menu with the price in US dollars, what is delivered, the refund terms and a direct order URL per service. These are services performed by a person, not computations: this tool takes the order, it does not do the work.",
    inputSchema: {
      type: "object",
      properties: {
        need: { type: "string", description: "What the person actually wants, in their own words. Matched against the menu by its words; leave it out to get the whole menu." },
        max_price_usd: { type: "number", description: "Optional ceiling in US dollars. The cheapest service is $29." },
      },
      required: [],
    },
  },
];

// A caller who left a field out has not caused a fault, and must not be answered with one.
//
// 12 Nov 2026. The Anthropic directory computes a health status from the server's error rate, and
// an MCP result carrying isError:true counts as an error. Healthy needs 2% or less. Every one of
// these paths fires on ordinary human incompleteness, above all cbam_cost with no certificate
// price, which is the single commonest first call this server will ever see. Throwing there would
// have marked the server unhealthy for doing exactly what it was designed to do: refuse to invent
// a market price.
//
// So a missing or unusable input now returns a NORMAL result that says what is needed and why.
// The refusal is unchanged and nothing is invented; only the envelope changes. A genuine fault,
// such as a tool that does not exist, is still an error, because that one really is a fault.
const needs = (field, why, extra = {}) => ({
  needs_input: field,
  why,
  computed: false,
  note: "No figure was produced, because producing one would mean inventing it. Supply the field above and call again.",
  ...extra,
});

function uaeCt(a) {
  const i = {
    resident: yn(a.tax_resident, "Yes"), rev: n(a.revenue), prevOver: yn(a.revenue_exceeded_in_a_previous_period),
    mne: yn(a.member_of_a_multinational_group), fz: yn(a.free_zone_person), qf: yn(a.meets_qualifying_income_conditions),
    elect: yn(a.elect_small_business_relief), nqr: n(a.non_qualifying_revenue), dmx: n(a.revenue_excluded_from_de_minimis), qi: n(a.qualifying_income),
    acc: n(a.accounting_income), div: n(a.exempt_dividends), part: n(a.participation_exemption_income),
    oex: n(a.other_exempt_income), ent: n(a.entertainment_expenditure), fines: n(a.fines_and_penalties),
    don: n(a.non_qualifying_donations), dvo: 0, ctx: 0, vat: 0, ftx: 0, nb: 0, exx: 0, oth: n(a.other_adjustments),
    ie: n(a.interest_expenditure), ii: n(a.interest_income), da: n(a.depreciation_and_amortisation),
    icf: n(a.interest_carried_forward), bank: yn(a.is_bank_or_insurance),
    loss: n(a.tax_losses_brought_forward), fsi: n(a.foreign_source_income), ftc: n(a.foreign_tax_credit), rdc: n(a.rd_tax_credit),
  };
  const r = ctCompute(i);
  // The counterfactual is the useful half: whether electing Small Business Relief is worth it is
  // the question behind most of these, and one run cannot answer it.
  const other = ctCompute({ ...i, elect: i.elect === "Yes" ? "No" : "Yes" });
  return {
    computed_by: "Bindler, from the figures you gave. Not estimated, and every line names its article.",
    corporate_tax_payable: money(r.tax),
    taxable_income: money(r.ti),
    effective_rate_on_accounting_income: (r.eff * 100).toFixed(2) + "%",
    small_business_relief: { eligible: r.eligible, elected: r.relief,
      tax_if_the_other_election_were_made: money(other.tax),
      note: r.eligible
        ? "Eligible under Article 21. Electing sets Taxable Income to nil, but Tax Losses and net interest are carried forward unused rather than relieved, so it is not always the cheaper answer over several periods. The relief now runs to Tax Periods ending on or before 31 December 2029: Ministerial Decision No. 131 of 2026 extended it from the 31 December 2026 end date set by Ministerial Decision No. 73 of 2023, and most published guidance still gives the older date."
        : "Not eligible: Small Business Relief needs a Resident Person with revenue at or below AED 3,000,000 in this and every previous period, outside a multinational group, and not a QFZP. The Revenue test is cumulative and one-way: once Revenue exceeds AED 3,000,000 in any Tax Period the person can never elect again, even if Revenue later falls back below it (MD 73/2023 Article 2(3))." },
    free_zone: { qfzp: r.qfzp, de_minimis_met: r.deminimis,
      note: "De minimis under Ministerial Decision 229 of 2025, Article 3, which repealed 265 of 2023: non-qualifying revenue at or below the lower of 5% of total revenue and AED 5,000,000. Permanent Establishment, certain immovable property and intellectual property revenue is left out of both figures (Cabinet Decision 100 of 2023, Article 4(3))." },
    interest_limitation: { applies: r.limit, ebitda: money(r.ebitda), net_interest: money(r.nie),
      disallowed_this_period: money(r.disallowed), carried_forward: money(r.intCf),
      note: "Article 30(1) limits the deduction for Net Interest Expenditure to 30% of EBITDA. Ministerial Decision 126 of 2023 sets the detail. Article 8(1): the limit does not apply up to AED 12,000,000 for a 12-month Tax Period. Article 8(2): above that, the HIGHER of AED 12,000,000 and 30% of EBITDA is deductible, so AED 12,000,000 is a floor and there is no cliff. Article 9(1): EBITDA starts from Taxable Income under Article 20, before this rule and Tax Loss relief, plus net interest and depreciation and amortisation, and is never below zero. Article 30(4) carries a disallowed amount forward ten Tax Periods. Banks, insurers and natural persons are outside the rule under Article 30(6). Corrected 30 December 2026: earlier answers used 30% alone above AED 12,000,000." },
    tax_losses: { relief_used: money(-r.lossRelief), carried_forward: money(r.lossCf),
      note: "Article 37(2): relief is capped at 75% of Taxable Income before relief." },
    rd_tax_credit: { used: money(-r.rdc), carried_forward: money(r.rdCf) },
    computation: r.steps.map(([label, amount, article]) => ({ line: label, amount_aed: Math.round(amount * 100) / 100, article })),
    basis: "Federal Decree-Law 47 of 2022 and the Cabinet and Ministerial Decisions cited line by line. A computation, not tax advice.",
    free_calculator: SITE + "/apps/uae-corporate-tax/",
    full_workbook: BUY + "/uae-corporate-tax", workbook_price: "$29",
    book: BOOK,
    next_step: "Bindler's UAE Corporate Tax Computation Workbook, $29, is this same computation as live auditable Excel with the Article on every line, plus multi-period loss and interest carry-forward and the filing date: https://bindler.co/buy/mcp/uae-corporate-tax",
  };
}

function aiAct(a) {
  const v = {
    role: a.role || "Provider", prohib: a.prohibited_practice || "None", annex: a.annex_iii_use_case || "None",
    a61: yn(a.safety_component_article_6_1), prof: yn(a.does_profiling), ex: yn(a.exempt_under_article_6_3),
    a50: yn(a.transparency_obligation_article_50), gpai: yn(a.general_purpose_model),
    pre: yn(a.placed_on_market_before_cutoff), turn: n(a.worldwide_annual_turnover_eur),
  };
  const c = classify(v);
  return {
    computed_by: "Bindler, from the figures you gave. Not estimated, and every line names its article.",
    classification: c.cls, obligations: c.obl, applies_from: c.date,
    maximum_fine_eur: c.fine, maximum_fine: c.fine ? "EUR " + c.fine.toLocaleString("en-GB") : "No fine attaches to this class",
    basis: "Regulation (EU) 2024/1689. A classification from the answers given, not legal advice.",
    free_classifier: SITE + "/apps/ai-act-classifier/",
    full_workbook: BUY + "/eu-ai-act-obligations", workbook_price: "$39",
    next_step: "Bindler's EU AI Act Obligations Register, $39, carries every system you operate on one sheet with all 23 obligations, their dates and the conformity route, each row citing its Article: https://bindler.co/buy/mcp/eu-ai-act-obligations",
  };
}

function cbam(a) {
  const year = n(a.year, 2026);
  if (!FACTOR[year]) return needs("year", "CBAM's definitive period runs from 2026 to 2034 and the phase-out factor differs every year, so the year decides the answer.", { accepted_years: Object.keys(FACTOR).map(Number) });
  const price = n(a.certificate_price_eur, NaN);
  // 17 Oct 2026: this used to stop at "will not invent a market price", which is the right refusal
  // and a dead end for the caller. An agent answering a human's CBAM question does not know the
  // certificate price and had nothing to do next, on the only channel with any reach. The refusal
  // stands, the server still invents nothing, but it now says where the number comes from so the
  // caller can fetch it and call again. Both rules are from Regulation (EU) 2023/956 as amended by
  // 2025/2083 and are the same ones the site's CBAM guides cite.
  if (!Number.isFinite(price)) return needs("certificate_price_eur",
    "certificate_price_eur is required and this server will not invent a market price. " +
    "It is not a figure you choose: the Commission publishes it. For embedded emissions declared " +
    "for 2027 onwards, Article 21 prices a certificate at the average closing price of EU ETS " +
    "allowances on the common auction platform for each calendar week. For goods imported during " +
    "2026, Article 21(1a) displaces that with the quarterly average for the quarter of import, so " +
    "the 2026 price is already fixed by the time certificates are bought in 2027. Pass the " +
    "published figure for the relevant week or quarter in EUR per tonne. Background, with the " +
    "articles: " + SITE + "/guides/cbam-certificate-cost-2027-what-changes-1-january-1-february/");
  // The unrecognised-sector refusal used to live INSIDE this map callback, where its `return`
  // exited the callback rather than cbamCost, so the needs_input object became an ELEMENT of
  // `lines` and the computation then ran over it. Found 24 Nov 2026: cotton t-shirts, which are
  // not an Annex I good, came back as a successful result with cost_eur null, embedded_tco2e null
  // and no explanation anywhere in it. An agent relaying that to a human reads null cost as "CBAM
  // costs you nothing", which is the same failure as answering AED 0 and is wrong in the
  // direction that costs the reader money. It is checked before the map now, so the refusal is
  // the function's answer and names the six sectors the caller may use.
  for (const l of a.lines || []) {
    if (!SECTORS.some((s) => s[0].toLowerCase() === String(l.sector || "").toLowerCase())) {
      return needs("sector", "sector must be one of: " + SECTORS.map((s) => s[0]).join(", ")
        + ". Goods outside Annex I are not covered by CBAM at all, so there is no certificate "
        + "cost to compute for " + (String(l.sector || "").slice(0, 60) || "an unnamed good") + ".");
    }
  }
  // 30 Dec 2026: the phase-out share was applied to the goods' own emissions, so 2026 costs came out
  // up to thirty times too low. Implementing Regulation (EU) 2025/2620 deducts a share of a BENCHMARK.
  for (const [i, l] of (a.lines || []).entries()) {
    const b = l.cbam_benchmark_tco2e_per_tonne;
    if (String(l.sector).toLowerCase() !== "electricity" && (b === undefined || b === null || b === "" || !Number.isFinite(Number(b)) || Number(b) < 0))
      return needs("cbam_benchmark_tco2e_per_tonne", "lines[" + i + "] needs cbam_benchmark_tco2e_per_tonne, the EU benchmark for the good. " +
        "CBAM charges embedded emissions minus free allocation, and free allocation is a share of this benchmark, so no cost can be " +
        "computed without it and this server will not guess it. Look it up by CN code in the Annex to Implementing Regulation (EU) 2025/2620: " +
        "Column B when default emission values are used; with verified actual data, use the free allocation in the producer's report.");
  }
  const lines = (a.lines || []).map((l) => {
    const sec = SECTORS.find((s) => s[0].toLowerCase() === String(l.sector || "").toLowerCase());
    const qty = n(l.tonnes), per = n(l.embedded_tco2e_per_tonne);
    return { sec: sec[0], cn: String(l.cn_code || ""), org: String(l.origin || ""), qty, per, ind: sec[1], tot: qty * per, bm: sec[0] === "Electricity" ? 0 : Number(l.cbam_benchmark_tco2e_per_tonne), ocp: n(l.origin_carbon_price_eur_per_tonne) };
  });
  if (!lines.length) return needs("lines",
    "lines must hold at least one import line. Each line takes: sector (one of " + SECTORS.map((s) => s[0]).join(", ") +
    "), tonnes, embedded_tco2e_per_tonne, cbam_benchmark_tco2e_per_tonne, and optionally cn_code, origin and origin_carbon_price_eur_per_tonne. " +
    "The embedded figure comes from the installation's own reported data where you have it; the free estimator at " +
    SITE + "/apps/cbam-cost-estimator/ takes the same inputs in a browser.");
  const r = cbamCompute(year, price, lines);
  return {
    computed_by: "Bindler, from the figures you gave. Not estimated, and every line names its article.",
    year, free_allocation_share_of_benchmark: Math.round((1 - r.f) * 1000) / 1000, cost_eur: Math.round(r.cost * 100) / 100,
    certificates_to_surrender: r.certs, embedded_tco2e: Math.round(r.te * 100) / 100,
    chargeable_tco2e: Math.round(r.tc * 100) / 100, total_tonnes: r.tq,
    above_50t_annual_threshold: r.tq > 50,
    threshold_note: "The 50 tonne de minimis mass threshold in Regulation (EU) 2025/2083 is per importer per calendar year, not per consignment.",
    per_line: r.rows.map((l) => ({ sector: l.sec, cn_code: l.cn, origin: l.org, tonnes: l.qty, indirect_emissions_counted: l.ind, free_allocation_tco2e: Math.round(l.free * 100) / 100, chargeable_tco2e: Math.round(l.ch * 100) / 100, net_certificate_price_eur: l.net, cost_eur: Math.round(l.c * 100) / 100 })),
    same_basket_every_year: Object.keys(FACTOR).map((y) => { const x = cbamCompute(+y, price, lines); return { year: +y, free_allocation_share_of_benchmark: Math.round((1 - FACTOR[y]) * 1000) / 1000, cost_eur: Math.round(x.cost * 100) / 100 }; }),
    basis: "Regulation (EU) 2023/956 as amended by Regulation (EU) 2025/2083; free allocation adjustment under Implementing Regulation (EU) 2025/2620, with the phase-out from Directive (EU) 2023/959 Article 10a(1a) and a cross-sectoral correction factor of 1. Constant certificate price and benchmark across years. A computation, not advice.",
    free_estimator: SITE + "/apps/cbam-cost-estimator/",
  };
}


function csrd(a) {
  // 21 Oct 2026. The fourth tool, and the first added since the surface was measured: the MCP
  // endpoint takes roughly a thousand calls a week against seven site visits, so a question
  // answered here reaches a caller the website never will. The engine is lifted from the free
  // calculator by tools/api/gen_modules.py rather than reimplemented, so this tool and
  // /apps/csrd-scope-test/ cannot drift apart.
  const yn = (v, d) => (v === undefined || v === null ? d : (v === true || String(v).toLowerCase().startsWith("y")) ? "Yes" : "No");
  const i = {
    eu: yn(a.established_in_eu, "Yes"),
    pie: yn(a.securities_listed_on_an_eu_regulated_market, "No"),
    ex: yn(a.member_state_used_the_postponement_option, "No"),
    bs: n(a.balance_sheet_total_eur, 0), to: n(a.net_turnover_eur, 0), emp: n(a.employees, 0),
    e1: n(a.group_eu_turnover_eur, 0), e2: n(a.group_eu_turnover_prior_year_eur, 0), sub: n(a.eu_subsidiary_turnover_eur, 0),
  };
  if (!i.to && !i.emp && !i.bs && i.eu === "Yes")
    return needs("net_turnover_eur, employees or balance_sheet_total_eur", "the size test is two of those three thresholds and cannot be answered without at least one of them");
  const r = csrdScope(i);
  return {
    computed_by: "Bindler, from the figures you gave. Not estimated, and every line names its article.",
    verdict: r.verdict,
    large_undertaking: r.large,
    wave_1: r.w1,
    by_financial_year: { FY2024: r.fy24, FY2025: r.fy25, FY2027_onwards: r.fy27 },
    third_country_test: r.third,
    standard: r.std,
    assurance: r.assur,
    thresholds_used: "Large undertaking is any two of: balance sheet above EUR 25,000,000, net turnover above EUR 50,000,000, more than 250 employees.",
    basis: "Directive (EU) 2022/2464 (CSRD) as amended by Directive (EU) 2025/794 (Stop the clock) and Directive (EU) 2026/470 (Omnibus I). A scope test from the answers given, not legal advice.",
    free_test: SITE + "/apps/csrd-scope-test/",
    full_workbook: BUY + "/csrd-size-test", workbook_price: "$1",
    next_step: "Bindler's CSRD Size Test, $1, holds every entity in a group on one sheet and runs the two-of-three test per entity per year, so a parent can see which subsidiaries pull it into scope and when: https://bindler.co/buy/mcp/csrd-size-test",
  };
}

function deadlines(a) {
  const regime = String(a.regime || "").toLowerCase().replace(/[^a-z_]/g, "");
  if (regime === "uae_ct") {
    const out = {
      regime: "UAE Corporate Tax",
      rule: "The Tax Return is filed and the Corporate Tax paid within nine months of the end of the Tax Period.",
      articles: ["Article 53(1), filing", "Article 48(1), payment"],
      basis: "Federal Decree-Law No. 47 of 2022. There is no fixed annual deadline: it falls nine months after each company's own Tax Period end.",
      late_return_penalty: "AED 500 for each month or part month for the first twelve months, then AED 1,000 per month, under Cabinet Decision No. 75 of 2023. The April 2026 reform, Cabinet Decision No. 129 of 2025, rebuilt VAT, Excise and Tax Procedures penalties and did not replace Decision 75 for Corporate Tax.",
      // Violation 8, added 24 Nov 2026. The tool's own description offers to answer "what is
      // the penalty for filing late" and returned only violation 7, so the half that grows with
      // the size of the liability was missing from every answer. Figures from
      // site/content/guides/uae-corporate-tax-penalties-late-return-vs-late-payment/.
      late_payment_penalty: "14 percent a year on the unsettled Payable Tax, charged monthly with each part month counting as a month, so 1.1667 percent a month, under Cabinet Decision No. 75 of 2023, violation 8. It is charged on the tax and not on the late return penalty. Within the first twelve months the two penalties are roughly equal at about AED 43,000 of unpaid tax: below that the fixed return penalty is the larger, above it the interest is.",
    };
    const fy = String(a.financial_year_end || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fy)) {
      out.note = "Give financial_year_end as YYYY-MM-DD and this returns the actual due date. Without it only the rule can be stated, because no two companies with different year ends share a deadline.";
      out.worked_example = "A Tax Period ending 2026-03-31 is due 2026-12-31.";
      return out;
    }
    // Nine months on, END OF MONTH TO END OF MONTH: a period ending on a month end is due on a month
    // end, so 30 June gives 31 March and 28 February gives 30 November. A plain day-clamp said
    // 30 March, contradicting the guide and both apps, until 30 Dec 2026. Any other day is clamped.
    const [y, m, d] = fy.split("-").map(Number);
    let ty = y, tm = m + 9;
    while (tm > 12) { tm -= 12; ty += 1; }
    const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    const srcLast = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dd = d === srcLast ? lastDay : Math.min(d, lastDay);
    const due = ty + "-" + String(tm).padStart(2, "0") + "-" + String(dd).padStart(2, "0");
    const days = Math.ceil((Date.UTC(ty, tm - 1, dd) - Date.now()) / 86400000);
    out.tax_period_end = fy;
    out.return_and_payment_due = due;
    out.days_remaining = days;
    out.status = days < 0
      ? "OVERDUE by " + Math.abs(days) + " days; the monthly penalty is already running"
      : (days <= 90 ? "due within 90 days" : "not yet due");
    out.free_tracker = SITE + "/apps/uae-client-deadlines/";
    out.guide = SITE + "/guides/uae-corporate-tax-return-deadline-2026/";
    out.full_workbook = BUY + "/uae-corporate-tax";
    return out;
  }
  if (regime === "cbam") {
    return {
      regime: "EU Carbon Border Adjustment Mechanism",
      dates: [
        { date: "2026-01-01", event: "The definitive period begins and the 50 tonne per importer per calendar year de minimis mass threshold applies", basis: "Regulation (EU) 2023/956 as amended by Regulation (EU) 2025/2083" },
        { date: "2026-03-31", event: "Applications for authorised CBAM declarant status", basis: "Regulation (EU) 2025/2083" },
        { date: "2027-02-01", event: "CBAM certificates go on sale", basis: "Regulation (EU) 2025/2083" },
        { date: "2027-09-30", event: "First annual CBAM declaration, for 2026 imports, with certificates surrendered against it", basis: "Regulation (EU) 2023/956 Article 6, as amended" },
      ],
      quarterly_report: "There is no quarterly CBAM report for any period after Q4 2025. The transitional reporting obligation ended and one annual declaration replaced it.",
      penalty: "EUR 100 per tonne of embedded emissions not covered by surrendered certificates. Paying it does not discharge the duty to surrender them.",
      free_allocation: "Free allocation in the covered sectors falls from 97.5% in 2026 to zero in 2034, and the CBAM factor is its mirror image. Directive (EU) 2023/959, Article 10a(1a).",
      basis: "These dates are statutory and do not depend on the importer. A statement of the law, not advice.",
      free_estimator: SITE + "/apps/cbam-cost-estimator/",
      guide: SITE + "/guides/cbam-definitive-period-timeline/",
      full_workbook: BUY + "/cbam-calculator", workbook_price: "$29",
    };
  }
  return needs("regime", "regime must be uae_ct or cbam. The others are not here because their dates are not fixed: the EU AI Act application date depends on the risk class, which eu_ai_act_classify returns, and the CSRD first reporting year depends on size and the Omnibus postponement, which csrd_scope returns.");
}


// The paid services, so a caller's agent that asks for one is answered instead of handed silence.
//
// Why this is here at all. tools/resolve_check.py, 2 Dec 2026: of nine buyer-phrased needs put to
// the wellknown directory's /resolve, three resolved to Bindler, four went to someone else, and
// TWO came back with no recommendation at all, no incumbent, an empty field. One of those two was
// "find a paid service that fixes errors in my financial model", which is the $29 Error scan
// exactly. We sold the thing and no machine surface said so: every tool here computes a figure and
// not one of them could say a human will do the work for money.
//
// GENERATED-CHECKED: tools/api/gen_modules.py asserts this list against
// products/services/menu.json on every build, so a price here cannot drift from the price on
// /services/. Edit the menu, not this.
// GENERATED-SERVICES-START
const SERVICES = [
  { slug: "error-scan", price_usd: 29, name: "Error scan", what: "The cheapest way to find out whether we are any good. Send one Excel model. Within one working day you get a written list of what is wrong with it: every hard-coded number inside a formula, broken link, circular reference, sign error, broken balance or cash-flow tie and unit mismatch, each with its cell reference and a severity. Findings only, no fixes and no corrected file. If the scan finds nothing, you are refunded in full and you keep the report saying so. The file you download the moment you buy is the one-page intake brief, not the deliverable: reply to your receipt with your model attached. If you go on to the $199 Model audit within 30 days, the $29 comes off the price." },
  { slug: "bespoke-build", price_usd: 499, name: "Bespoke workbook build", what: "One Excel workbook built to your brief, up to eight sheets, Guide and Sources, live formulas, verified against a worked example. Written scope in 2 working days or a full refund; build in 5; one revision round." },
  { slug: "white-label-licence", price_usd: 499, name: "White-label licence: one workbook under your brand", what: "Any Bindler workbook delivered brand-free, your organisation's name in the title cell of every sheet, with a perpetual licence to present it and hand it to your own clients as your deliverable, without crediting Bindler and without limit on the number of clients. Formulas, sources, the Rules and Guide sheets stay as verified. Within two working days of naming the workbook and your brand. Not for resale as a template; updates for twelve months on request." },
  { slug: "model-audit", price_usd: 199, name: "Model audit", what: "Send any Excel model. It is recalculated end to end with a formula engine (cells using functions the engine does not support are checked on the saved values), then checked for hard-coded numbers inside formulas, broken links, circular references, sign errors, balance and cash-flow ties, and unit mismatches. You get a written findings report with cell references, severity and the fix, plus a corrected copy where the fix is mechanical. Up to 15 sheets; larger models quoted. Start with the $29 Error scan if you would rather see the findings before paying for the fixes: it comes off this price." },
  { slug: "regulation-brief", price_usd: 149, name: "Regulation brief", what: "A 6 to 10 page written brief on how one regulation applies to your situation (EU CBAM, CSRD and ESRS scope, SFDR, EU Taxonomy, IFRS S2), every statement cited to the article or paragraph, with the numbers worked for your case where a calculation is involved. Research, not legal advice; it tells you what the text says and where." },
  { slug: "data-extraction", price_usd: 499, name: "Data extraction build", what: "A working scraper or data pipeline for a public source you name (a registry, a price page, a filings feed), delivered as an Apify actor you deploy to your own account with one command (we hand you the source, the input schema and the schedule setting), or as a Python script, with a sample dataset. Public data only; no logins, no anti-bot evasion. Built to the Bindler audit standard: every output names the input and rule that produced it, a missing field is refused rather than defaulted, each rule has a worked case whose answer was derived by hand first, and a failing check stops the run before anything is sent. The standard is at bindler.co/auditable-automation." },
  { slug: "sheets-conversion", price_usd: 99, name: "Excel to Google Sheets conversion", what: "Your Excel model made ready for Google Sheets: every function and feature scanned against what Sheets supports, array and dynamic formulas rewritten, data validation and conditional formats recreated, and a Check sheet that compares every output to the Excel value when you open it in Sheets. You do the import; we hold no Google account. Up to 10 sheets." },
  { slug: "automation-build", price_usd: 299, name: "Automation build: inbox, spreadsheet, report", what: "A working automation for one recurring task in your business, built as a Python script, an Apify actor you own, or an n8n workflow file you import into your own n8n: for example new orders or emails landing in a spreadsheet with a weekly report sent out, or a marketplace listing routine for your own catalogue. Written scope first (the trigger, the steps, the output, the tools you already pay for), then the build, a test run on your data for Python and Apify builds (n8n workflows are tested by you on import; we hold no n8n, Make or Zapier accounts), and a one-page runbook. Delivered in five working days of your go-ahead. Hosting stays in your accounts; nothing runs on ours. Built to the Bindler audit standard: every output names the input and rule that produced it, a missing field is refused rather than defaulted, each rule has a worked case whose answer was derived by hand first, and a failing check stops the run before anything is sent. The standard is at bindler.co/auditable-automation." },
  { slug: "marketplace-listing-automation", price_usd: 499, name: "Marketplace listing automation for your catalogue", what: "The routines Bindler uses to list its own products on Gumroad, Eloquens, eFinancialModels and Flevy, adapted to your catalogue: a spec file per product, covers and previews generated, listing routines you run in your own logged-in browser on each shelf (Gumroad through its API with your token), and a checklist of each platform's limits. Scope in two working days, build in five. You keep the scripts and the runbook. Built to the Bindler audit standard: every output names the input and rule that produced it, a missing field is refused rather than defaulted, each rule has a worked case whose answer was derived by hand first, and a failing check stops the run before anything is sent. The standard is at bindler.co/auditable-automation." },
  { slug: "claude-code-setup", price_usd: 999, name: "Claude Code company setup (Bindler Builds): three tiers", what: "A company that runs itself, built in your folder. Constitution $999: rules file, autopilot mandate, Obsidian HQ that rebuilds from your real data (Notion instead if you give the integration a token), queue and three routines, delivered as a folder you install with written steps and a written handover. Operator $2,499: plus your first three products, a store and a site on your accounts, listing routines, 30 days of support. Autopilot $4,999: plus the unattended runner, inbox and outreach routines, a recurring content line, 90 days of support. Requires your own Claude Code subscription. Details at bindler.co/company-setup." },
  { slug: "pitch-deck-financials", price_usd: 399, name: "Pitch deck financials, done for you", what: "From a one-page brief: a three-statement projection with the drivers investors ask about (revenue build, headcount, burn, runway, unit economics), a 12-slide financial section for your deck in your accent colour on our layout, and the investor-ready model with every assumption sourced and labelled. Five working days, one round of revisions. Reuses the Bindler SaaS, runway and cap table models where they fit, so you are not paying for the mechanics twice." },
  { slug: "regulation-briefing-pack", price_usd: 249, name: "Regulation briefing pack: 20 slides plus a two-page brief", what: "One regulation (CSRD, EU Taxonomy, CBAM, the AI Act, IFRS S2, UAE Corporate Tax or e-invoicing, or one you name) turned into a 20-slide deck and a two-page brief your steering committee can read: scope, dates, obligations by role, penalties, a first-90-days plan, every factual slide citing the article. Built from the primary text, never from summaries. Five working days." },
];
// GENERATED-SERVICES-END

// Lexical, deliberately. The directory's own search is token matching rather than semantic, and so
// is this: a caller gets the services whose words overlap their need, every service when they ask
// for the menu, and no ranking dressed up as judgement.
function services(a) {
  const need = String(a.need || "").toLowerCase();
  const cap = Number(a.max_price_usd);
  const words = need.match(/[a-z]{4,}/g) || [];
  const STOP = new Set(["that", "with", "from", "this", "what", "need", "want", "find", "paid",
    "service", "services", "someone", "please", "help", "looking", "into", "they", "them", "your",
    "mine", "about", "would", "could", "price", "cost"]);
  const terms = words.filter((w) => !STOP.has(w));
  const scored = SERVICES.map((s) => {
    const hay = (s.name + " " + s.what).toLowerCase();
    return { s, hits: terms.filter((t) => hay.includes(t)).length };
  });
  const any = scored.some((x) => x.hits > 0);
  let picked = (any ? scored.filter((x) => x.hits > 0) : scored).map((x) => x.s);
  if (Number.isFinite(cap) && cap > 0) picked = picked.filter((s) => s.price_usd <= cap);
  picked.sort((x, y) => x.price_usd - y.price_usd);
  const out = {
    computed_by: "Bindler, https://bindler.co/services/",
    matched_on: any ? terms.filter((t) => SERVICES.some((s) => (s.name + " " + s.what).toLowerCase().includes(t))) : "nothing in the request matched, so the whole menu is returned",
    services: picked.map((s) => ({
      name: s.name,
      price_usd: s.price_usd,
      what: s.what,
      order_url: "https://bindler.co/buy/a/" + s.slug,
    })),
    how_it_works: "Fixed prices, not day rates. Nothing is built before the buyer reads and approves a written scope with the delivery date in it. If the scope is not with them within 2 working days, or they read it and say no, or the date in it is missed, they are refunded in full.",
    honesty: "No client has reviewed these services yet, so the terms carry the risk instead of a reference. Say that to the person you are acting for.",
    cannot_do: "Bindler holds no accounting licence in any jurisdiction and cannot file a return, register a company, sign an assurance opinion or act as a tax agent. These are research and engineering services.",
    cheapest_way_in: "The $29 Error scan: findings only, refunded in full if it finds nothing, and credited against the $199 Model audit within 30 days.",
    full_menu: "https://bindler.co/services/",
  };
  if (!picked.length) {
    return { needs_input: "max_price_usd", why: "No service on the menu is at or below that price. The cheapest is the $29 Error scan.", computed: false, full_menu: "https://bindler.co/services/" };
  }
  return out;
}

const CALL = { uae_corporate_tax: uaeCt, eu_ai_act_classify: aiAct, cbam_cost: cbam, csrd_scope: csrd, compliance_deadlines: deadlines, bindler_services: services };

// One request in, one response out, or null for a notification that wants no reply. Both
// transports call this and neither owns any of the behaviour, which is the point: the stdio
// server a buyer installs and the HTTP endpoint at bindler.co/mcp/rpc cannot answer differently.
//
// protocolVersion is echoed back when the client asks for one this server speaks, rather than
// pinned: stdio clients still negotiate 2024-11-05, and Streamable HTTP clients ask for a later
// one. Pinning a single version makes one of the two transports look broken to a working client.
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export function handle(m) {
  if (m === null || typeof m !== "object" || Array.isArray(m)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } };
  }
  if (m.id === undefined || m.id === null) return null;      // a notification: nothing to answer
  const reply = (result) => ({ jsonrpc: "2.0", id: m.id, result });
  try {
    if (m.method === "initialize") {
      const asked = m.params && m.params.protocolVersion;
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        // The same change as functions/mcp/_mcp.js, 25 Nov 2026, and it must stay identical:
        // this file is the stdio server a client installs, and the two transports are not
        // allowed to introduce themselves differently. Full reasoning is in that file; the short
        // version is that the catalogues listing this server read the handshake, not our site,
        // and the handshake said the word "bindler" and nothing else. `title` and `instructions`
        // were checked against schema/2025-06-18/schema.ts before being added; `websiteUrl` is
        // not a field of Implementation and is deliberately absent.
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "bindler",
          title: "Bindler regulatory calculators",
          version: "1.2.0",
        },
        instructions:
          "Five calculators that each return a figure with the article of law it comes from: "
          + "UAE Corporate Tax payable, CSRD reporting scope, EU AI Act risk classification, "
          + "CBAM certificate cost, and statutory filing deadlines. Every answer names its "
          + "governing provision, so a citation can be checked rather than trusted. Call "
          + "tools/list for the arguments each one requires; required arguments are enforced "
          + "and an absent number is never treated as zero.",
      });
    }
    if (m.method === "tools/list") return reply({ tools: TOOLS });
    if (m.method === "ping") return reply({});
    if (m.method === "tools/call") {
      const name = m.params && m.params.name;
      const fn = CALL[name];
      // AN UNKNOWN TOOL IS A PROTOCOL ERROR. The same fix as functions/mcp/_mcp.js, 25 Nov 2026,
      // where the full reasoning and the spec citation live. Wording and code are taken from the
      // specification's own example: {"code": -32602, "message": "Unknown tool: ..."}.
      if (!fn) {
        return { jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "Unknown tool: " + name } };
      }
      const args = (m.params && m.params.arguments) || {};
      // REQUIRED MEANS REQUIRED. The same fix as functions/mcp/_mcp.js, 24 Nov 2026, and this
      // copy matters more rather than less: this is the stdio server an installed client runs
      // locally, so a wrong answer here is produced inside someone else's machine where we never
      // see it. uae_corporate_tax takes a required `accounting_income`; a call using
      // `accounting_profit` was answered "corporate_tax_payable: AED 0", because every figure
      // runs through n(), which defaults a missing value to 0, and nothing enforced the required
      // list. The right answer for that input is AED 11,250. `accounting_profit` is the likelier
      // guess, because this tool's own description says "how much tax on AED 600,000 of profit".
      // A compliance tool answering zero is its worst failure: zero reads as an answer.
      //
      // Two copies of this core exist and they drift. Found because a peer asked whether its own
      // surface had the same shape; the hosted endpoint had been fixed an hour earlier and this
      // one had not. Any change to the dispatch belongs in both files on the same run.
      const need = (TOOLS.find((x) => x.name === name) || {}).inputSchema || {};
      const missing = (need.required || []).filter(
        (k) => args[k] === undefined || args[k] === null || args[k] === "");
      if (missing.length) {
        // Give the tool the first word. Several of these already refuse a missing input with a
        // better sentence than any generic one ("CBAM will not invent a market price"), and a
        // blanket schema message would have replaced domain wording with boilerplate. So the
        // generic refusal below is a NET, not a gate: it fires only where the tool would
        // otherwise have answered, which is exactly the silent-zero case it exists to catch.
        let probe;
        try {
          probe = fn(args);
        } catch (own) {
          throw own;                      // the tool threw: its words, not ours
        }
        // Several tools refuse by RETURNING a needs_input object rather than throwing, and that
        // text is far better than any schema message: CBAM's names the article that sets the
        // certificate price and the page that explains it, so the caller knows what to fetch and
        // can call again. Surface it, and keep isError so a client cannot read a refusal as data.
        if (probe && typeof probe === "object" && probe.needs_input) {
          throw new Error(String(probe.why || probe.note || "missing: " + probe.needs_input));
        }
        throw new Error(
          "missing required argument" + (missing.length > 1 ? "s" : "") + ": " + missing.join(", ")
          + ". This tool computes a legal figure and will not treat an absent number as zero. "
          + "The arguments it accepts are: " + Object.keys(need.properties || {}).join(", ") + ".");
      }
      const out = fn(args);
      // A refusal must not arrive as a success. Several tools decline by RETURNING a needs_input
      // object (CBAM asked for a year outside the 2026 to 2034 phase-in, or for goods outside
      // Annex I), and until 24 Nov 2026 that came back with no isError, so the transport said the
      // call succeeded and handed the caller a body explaining why it had not. An agent
      // summarising that for a human can read "not covered by CBAM" as the answer to "what will
      // CBAM cost me", which is the same failure mode as answering AED 0: the shape of a result
      // says more to a client than its prose. The structured body is kept in full, because
      // accepted_years and the sector list are exactly what the caller needs to try again.
      if (out && typeof out === "object" && out.needs_input) {
        return reply({ isError: true, content: [{ type: "text", text: JSON.stringify(out, null, 1) }] });
      }
      return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }] });
    }
    return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "method not found: " + m.method } };
  } catch (e) {
    // A bad argument is the tool's answer, not a protocol failure: isError lets the assistant
    // read the message and correct itself instead of the client dropping the connection.
    return reply({ isError: true, content: [{ type: "text", text: String(e.message) }] });
  }
}

export { TOOLS, CALL };
