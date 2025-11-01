# Sample Test Files Created

## 📁 Files Available for Testing

### 1. **sample-data.txt** (Plain Text)
**Location:** `test-files/sample-data.txt`

**Contains:**
- Multiple email addresses
- Phone numbers (various formats)
- API keys and tokens
- IP addresses
- Social Security Number
- Credit card number
- Database connection strings

**Perfect for testing:**
- Plain text redaction
- Pattern matching
- AI semantic understanding

---

### 2. **company-directory.html** (HTML Document)
**Location:** `test-files/company-directory.html`

**Contains:**
- Styled HTML with CSS
- Multiple sections with different data types
- Emails in various HTML elements
- Phone numbers with different formatting
- API keys in spans with classes
- IP addresses
- Credit card numbers
- Executive contact information

**Perfect for testing:**
- HTML DOM parsing
- Structure preservation
- Styled content redaction
- Complex HTML scenarios

**Features:**
- Professional styling with gradients
- Multiple sections (contacts, phones, API, network, executives, billing)
- Sensitive data marked with special CSS classes
- Realistic corporate directory layout

---

### 3. **employee-data.csv** (CSV/Excel Compatible)
**Location:** `test-files/employee-data.csv`

**Contains:**
- 10 employee records
- Columns: Department, Employee Name, Email, Phone, Employee ID, Office Location, Credit Card, API Key
- Mix of sensitive data types in structured format

**Perfect for testing:**
- Excel/spreadsheet redaction
- Cell-by-cell processing
- Column-based data handling
- Batch redaction

**Note:** This is a CSV file that Excel can open. For testing native .xlsx format:

#### Creating a Native Excel File (.xlsx)

**Option 1: Manual Creation**
1. Open Excel
2. Copy the CSV data
3. Paste into Excel
4. Add formatting (colors, borders, etc.)
5. Save as `.xlsx` format
6. Name it `employee-data.xlsx`

**Option 2: Using Node.js Script**
Create `create-excel.js`:
```javascript
import XLSX from 'xlsx';

const data = [
  ['Department', 'Employee Name', 'Email', 'Phone', 'Employee ID', 'Office Location', 'Credit Card', 'API Key'],
  ['Sales', 'John Smith', 'john.smith@acmecorp.com', '555-123-4001', 'EMP-2024-0001', 'Tech City HQ', '4532-1111-2222-3333', 'sk-sales-abc123'],
  ['Marketing', 'Jane Doe', 'jane.doe@acmecorp.com', '555-123-4002', 'EMP-2024-0002', 'Tech City HQ', '4532-4444-5555-6666', 'sk-mkt-def456'],
  // ... more rows
];

const ws = XLSX.utils.aoa_to_sheet(data);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'Employees');
XLSX.writeFile(wb, 'test-files/employee-data.xlsx');
```

Run: `node create-excel.js`

---

## 🧪 Testing Instructions

### Test 1: Plain Text File
```bash
1. Open the extension side panel
2. Enable "Auto Redaction"
3. Add patterns: "email addresses", "phone numbers", "API keys"
4. Click "Choose File"
5. Select: test-files/sample-data.txt
6. Wait for processing
7. Click download link
8. Open downloaded file
9. Verify: All emails, phones, and API keys are redacted
```

**Expected Result:**
- Emails replaced with fake emails
- Phones replaced with generic numbers
- API keys masked or replaced
- IP addresses changed to example IPs

---

### Test 2: HTML File
```bash
1. Keep redaction enabled with same patterns
2. Click "Choose File"
3. Select: test-files/company-directory.html
4. Wait for processing
5. Click download link
6. Open in browser
7. Verify: HTML structure preserved, sensitive data redacted
```

**Expected Result:**
- HTML renders correctly with all styling
- Sensitive data replaced while maintaining layout
- CSS classes and structure intact
- All sensitive spans/divs redacted

---

### Test 3: CSV/Excel File
```bash
1. Keep redaction enabled
2. Add pattern: "credit card numbers"
3. Click "Choose File"
4. Select: test-files/employee-data.csv (or .xlsx if created)
5. Wait for processing (may take longer - 10 employees × 8 cells each)
6. Check console for: "X cells redacted out of Y total"
7. Click download link
8. Open in Excel
9. Verify: Email, Phone, Credit Card, and API Key columns redacted
```

**Expected Result:**
- Spreadsheet opens correctly
- Column headers unchanged
- Department, Name, Employee ID, Location unchanged
- Email, Phone, Credit Card, API Key columns redacted
- Statistics shown: e.g., "40 cells redacted out of 80 total"

---

## 📊 Sample Data Summary

| File Type | Sensitive Data Types | Use Case |
|-----------|---------------------|----------|
| **TXT** | Emails (5), Phones (6), API Keys (3), IPs (3), SSN (1), CC (1) | Text redaction, Pattern matching |
| **HTML** | Emails (8), Phones (9), API Keys (3), IPs (4), CCs (2) | DOM preservation, Complex structure |
| **CSV/Excel** | Emails (10), Phones (10), CCs (10), API Keys (10), IDs (10) | Cell-by-cell, Batch processing |

---

## 🎯 What to Look For

### Successful Redaction
✅ Original sensitive data completely replaced
✅ Replacement data maintains format (email format, phone format, etc.)
✅ File structure/formatting preserved
✅ File opens correctly after redaction
✅ No corruption or errors

### AI Quality Check
✅ Semantic understanding (e.g., "contact information" catches emails AND phones)
✅ Context preservation (fake data looks realistic)
✅ Natural language patterns work (e.g., "API keys" catches various token formats)
✅ No false positives (legitimate data unchanged)

### Performance Check
- Text file: < 2 seconds
- HTML file: < 3 seconds
- CSV/Excel: 2-5 seconds per row (depends on cell count)

---

## 💡 Additional Test Scenarios

### Edge Cases
1. **Empty patterns** - Should warn user
2. **Redaction disabled** - Should warn user
3. **No sensitive data** - Should show "No sensitive data detected"
4. **Large files** - Test with 100+ row spreadsheet
5. **Special characters** - Test emails with +, -, _ symbols

### Pattern Variations
Try these pattern descriptions:
- "personal information"
- "financial data"
- "authentication credentials"
- "network addresses"
- "contact details"

Each should trigger appropriate redaction based on AI understanding.

---

## 🚀 Quick Start

```bash
# 1. Navigate to test files
cd test-files

# 2. Verify files exist
ls -la

# 3. Open extension
# - Click extension icon
# - Open side panel

# 4. Test each file type
# - Start with TXT (simplest)
# - Move to HTML (visual verification)
# - Finish with CSV/Excel (most complex)

# 5. Check downloads folder
# - sample-data_redacted.txt
# - company-directory_redacted.html
# - employee-data_redacted.xlsx
```

---

## 📝 Notes

- All files contain **realistic but fictional** data
- Safe to use for testing and demos
- Mix of common and edge-case formats
- Designed to test different aspects of redaction
- Can be modified to add more test cases

**Happy Testing! 🎉**
