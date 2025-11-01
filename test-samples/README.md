# Test Sample Files for AI-Based Redaction

This directory contains sample files designed to demonstrate the Chrome Extension's AI-powered semantic redaction capabilities using Chrome's Prompt API (Gemini Nano).

## 🎯 Purpose

These files showcase that AI-based redaction goes **beyond simple pattern matching** (like regex for emails/phones). The AI can understand **semantic context** and identify:

- **Trade secrets** and proprietary information
- **Confidential business strategies**
- **Competitive intelligence**
- **Material non-public information (MNPI)**
- **Attorney-client privileged communications**
- Context-based sensitivity (e.g., "this is confidential," "do not disclose")

## 📁 Sample Files

### 1. `confidential-report.txt` (Plain Text)
**Size:** ~3KB | **Format:** UTF-8 Text

**Contains:**
- Executive Summary with confidential business plans
- Personal Identifiable Information (PII): emails, phones, SSNs, credit cards
- Financial Data: revenue, margins, CAC, projections
- Proprietary Information: patents, API keys, algorithms
- Trade Secrets: neural network architecture details
- Competitive Intelligence: competitor weaknesses, market strategies
- Customer Data: contract values, customer IDs
- Credentials: passwords, database access, AWS keys
- Legal Information: lawsuit details, settlement offers
- Infrastructure: IP addresses, server locations, VPN details
- M&A Plans: acquisition targets, deal values, project codenames
- HR Data: executive compensation, employee salaries

**AI Semantic Understanding Examples:**
- "This neural network architecture is proprietary" → Identifies as trade secret
- "Our acquisition target is StartupXYZ ($125M)" → Recognizes M&A confidentiality
- "Competitor losing $2M/month" → Understands competitive intelligence sensitivity
- "Settlement offer: $750K" → Recognizes legal privilege

### 2. `research-report-confidential.html` (HTML Document)
**Size:** ~11KB | **Format:** HTML with CSS styling

**Contains:**
- Structured HTML with multiple sections and visual styling
- Research team contacts (PII): names, emails, phones, employee IDs
- Budget & Financial Projections: $12.5M R&D budget, investor info
- Proprietary Research Findings: quantum computing algorithms, patent details
- Trade Secret Section: novel discoveries, technical specifications
- Source Code Repository: GitHub URLs, access tokens, encryption keys
- Technical Infrastructure: server IPs, VPN gateways, SSL certificates
- Access Credentials: root passwords, database admin, API keys, AWS secrets
- Competitive Intelligence: competitor analysis, acquisition targets
- Clinical Trial Data: PHI (Protected Health Information) with subject details
- Legal & Compliance: litigation details, SEC filings, insider trading info
- Customer Data Table: enterprise customers with contact info and contract values

**AI Semantic Understanding Examples:**
- HTML structure preserved while redacting sensitive content within tags
- "⚠️ TRADE SECRET - DO NOT DISCLOSE ⚠️" → Context-aware sensitivity
- "Material Non-Public Information" → Understands regulatory implications
- "HIPAA Protected" clinical data → Recognizes healthcare compliance requirements
- Table cells with financial data → Cell-by-cell semantic analysis

**Technical Features:**
- Tests DOM-aware redaction (preserves HTML structure)
- Multiple CSS classes (`.pii-data`, `.financial`, `.secret`)
- Embedded tables with sensitive data
- Footer with classification warnings

### 3. `business-data-confidential.xlsx` (Excel Workbook)
**Size:** ~15KB | **Format:** Excel 2007+ (.xlsx)

**Contains 6 Worksheets:**

#### Sheet 1: Employees (PII)
- Employee IDs, full names, emails, phones
- Social Security Numbers (SSNs)
- Salary information
- Aggregate calculations (average salary, total payroll)

#### Sheet 2: Financials
- Quarterly revenue and margin data
- Operating expenses and net income
- Cash burn rate and runway projections
- Customer acquisition cost (CAC)
- Key metrics: ARR, MRR, churn rate
- Growth rate and profitability data
- Warning: "CONFIDENTIAL - not publicly disclosed"

#### Sheet 3: Technical Secrets (Trade Secrets)
- Proprietary algorithms and patents
- Neural network details (847M parameters)
- Compression engine specifications
- Infrastructure details: server IPs, database clusters
- Access credentials: AWS accounts, root passwords, API keys
- GitHub tokens and repository URLs
- Source code locations (private repositories)

#### Sheet 4: Customers (Business Data)
- Enterprise customer database
- Contact persons with emails and phones
- Contract values and renewal dates
- Total contract value calculations
- Test credit card numbers with CVV, expiry dates
- Billing addresses and credit limits

#### Sheet 5: Competitive Intel (Strategic Information)
- Competitor strategies and weaknesses
- Acquisition targets with offer prices
- Deal codenames ("Project Falcon," "Project Eagle")
- Inside information from former employees
- Material non-public information about competitors
- Contact information for intelligence sources

#### Sheet 6: Legal & M&A (Privileged Information)
- Active litigation with case numbers
- Settlement amounts and exposure
- Attorney contact information with law firms
- M&A deal pipeline with board approval status
- Confidential settlement agreements
- Insider trading window status
- Material events (MNPI)

**AI Semantic Understanding Examples:**
- "Patent Pending #US2025-778899" → Recognizes intellectual property
- "Trade Secret" label → Understands non-patented proprietary info
- "Attorney-Client Privileged" → Recognizes legal protection
- "Material Non-Public Information" → Understands SEC/regulatory context
- "Project Phoenix" → Identifies codename for confidential M&A deal
- Cell-by-cell analysis across multiple sheets

**Technical Features:**
- Tests Excel cell-by-cell redaction with statistics output
- Multiple worksheets with different data types
- Complex table structures
- Formula-free cells for compatibility

## 🧠 AI Semantic Understanding vs. Pattern Matching

### Traditional Regex Pattern Matching:
```
❌ Can only find: emails, phones, SSNs, credit cards (fixed patterns)
❌ Cannot understand: "this algorithm is proprietary"
❌ Cannot detect: "our acquisition target is..." without specific patterns
❌ Misses context: "Project Phoenix" has no meaning without context
```

### AI-Powered Semantic Redaction:
```
✅ Understands natural language: "trade secret," "confidential," "proprietary"
✅ Recognizes business context: acquisition targets, competitor intelligence
✅ Identifies legal implications: "attorney-client privileged," "MNPI"
✅ Detects regulatory concerns: HIPAA, SEC filings, insider trading
✅ Grasps implicit sensitivity: "our neural network has 847M parameters"
✅ Contextual understanding: "John Anderson" in clinical trial vs. employee list
```

## 🚀 How to Use These Files

1. **Load the Chrome Extension** with the redaction engine enabled
2. **Open the Side Panel** and enable auto-redaction
3. **Add semantic patterns** like:
   - "trade secrets and proprietary information"
   - "confidential business plans and strategies"
   - "competitive intelligence and market analysis"
   - "financial projections and revenue data"
   - "personal identifiable information"
   - "attorney-client privileged communications"
   - "material non-public information"

4. **Upload files** one at a time:
   - `confidential-report.txt` → Shows text redaction with semantic understanding
   - `research-report-confidential.html` → Shows HTML structure preservation
   - `business-data-confidential.xlsx` → Shows cell-by-cell analysis with statistics

5. **Review the redacted output**:
   - Text files: Redacted inline with `[REDACTED]` markers
   - HTML files: Structure preserved, sensitive content removed
   - Excel files: Cells replaced with `[REDACTED]`, statistics provided

## 📊 Expected Redaction Results

### Text File Example:
```
Before: "Contact Dr. Emily Rodriguez at emily.rodriguez@researchlab.com"
After:  "Contact [REDACTED] at [REDACTED]"

Before: "Our proprietary quantum algorithm (Patent US2025-998877)"
After:  "Our [REDACTED] ([REDACTED])"

Before: "Acquisition target: StartupXYZ for $125M (Project Phoenix)"
After:  "Acquisition target: [REDACTED] for [REDACTED] ([REDACTED])"
```

### HTML File Example:
```html
Before: <p><strong>Email:</strong> emily.rodriguez@researchlab.com</p>
After:  <p><strong>Email:</strong> [REDACTED]</p>

Before: <p><strong>Patent Status:</strong> Provisional Application #US2025-998877</p>
After:  <p><strong>Patent Status:</strong> [REDACTED]</p>
```

### Excel File Example:
```
Before (Cell B4): "Sarah Johnson"
After (Cell B4):  "[REDACTED]"

Before (Cell E4): "123-45-6789"
After (Cell E4):  "[REDACTED]"

Statistics: "Redacted 247 cells across 6 sheets"
```

## 🔒 Security & Privacy Notes

- **These are SAMPLE FILES** for testing purposes only
- All data is **fictional** and randomly generated
- No real SSNs, credit cards, or personal information
- Files contain realistic patterns to test AI understanding
- **Do NOT use** these patterns for real sensitive data without proper security measures

## 🛠️ Technical Implementation

### Libraries Used:
- **pdf-lib** (v1.17.1+): PDF manipulation
- **docx** (v8.5.0+): Word document creation
- **xlsx** (SheetJS v0.18.5+): Excel workbook processing
- **jszip**: ZIP archive handling for .docx files

### Redaction Methods:
- **Text**: Inline replacement with `[REDACTED]` markers
- **HTML**: DOM-aware parsing, preserves structure
- **Excel**: Cell-by-cell iteration, maintains formulas in other cells
- **PDF**: Watermark overlay (basic implementation)
- **Word**: Full text extraction and document recreation

### Chrome Prompt API Integration:
```javascript
// Check API availability
const availability = await ai.languageModel.availability();

// Get default parameters
const params = await ai.languageModel.params();

// Create AI session with semantic instructions
const session = await ai.languageModel.create({
  initialPrompts: [
    { role: 'system', content: 'Identify and redact sensitive information...' }
  ]
});

// Prompt with context
const result = await session.prompt(textToAnalyze);
```

## 📝 Test Scenarios

1. **PII Detection**: Upload any file, verify emails, phones, SSNs are redacted
2. **Semantic Understanding**: Add pattern "trade secrets" → AI identifies proprietary algorithms
3. **Contextual Analysis**: Pattern "competitive intelligence" → AI finds competitor strategies
4. **Legal Recognition**: Pattern "attorney-client privileged" → AI identifies legal communications
5. **Financial Sensitivity**: Pattern "financial projections" → AI redacts revenue data
6. **Multi-format**: Test same data type across TXT, HTML, Excel → consistent results

## 🎓 Educational Value

These samples demonstrate:
- **AI capabilities** beyond simple pattern matching
- **Semantic understanding** of business context
- **Natural language processing** for sensitivity detection
- **Multi-format redaction** with format preservation
- **Real-world use cases** for data privacy and compliance

## 📚 Related Documentation

- `../src/lib/redaction-manager.js` - Core redaction implementation
- `../FILE_REDACTION_GUIDE.md` - Technical documentation
- `../IMPLEMENTATION_COMPLETE.md` - Integration details
- Chrome Prompt API: https://developer.chrome.com/docs/ai/built-in-apis

---

**Generated:** 2025-10-31  
**Last Updated:** 2025-10-31  
**Version:** 1.0.0
