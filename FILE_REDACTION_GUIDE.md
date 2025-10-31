# File Redaction Integration Guide

## Overview

The redaction engine has been updated to support file redaction in addition to text redaction. This guide explains how to integrate external libraries for full file support.

## Supported File Types

### Currently Implemented
- ✅ **Plain Text (.txt)** - Fully functional
- ✅ **HTML (.html, .htm)** - Fully functional with DOM manipulation

### Requires External Libraries
- ⚠️ **PDF (.pdf)** - Requires `pdf-lib`
- ⚠️ **Word (.docx, .doc)** - Requires `docx`
- ⚠️ **Excel (.xlsx, .xls)** - Requires `xlsx` (SheetJS)

## Installation Instructions

### For PDF Support

Install pdf-lib:
```bash
npm install pdf-lib
```

Then import in `redaction-manager.js`:
```javascript
import { PDFDocument } from 'pdf-lib';
```

Update the `_redactPDF` method:
```javascript
async _redactPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const pages = pdfDoc.getPages();
  
  for (const page of pages) {
    const textContent = await page.getTextContent();
    const text = textContent.items.map(item => item.str).join(' ');
    
    const result = await this.redactText(text);
    
    if (result.redacted) {
      // Overlay black rectangles on sensitive text positions
      // This requires extracting text position information
      // and drawing rectangles over those positions
    }
  }
  
  const pdfBytes = await pdfDoc.save();
  return {
    content: pdfBytes,
    filename: file.name.replace('.pdf', '_redacted.pdf'),
    type: 'application/pdf',
    redacted: true
  };
}
```

### For Word Document Support

Install docx:
```bash
npm install docx
```

Then import in `redaction-manager.js`:
```javascript
import { Document, Packer, Paragraph, TextRun } from 'docx';
```

Update the `_redactWord` method:
```javascript
async _redactWord(file) {
  const arrayBuffer = await file.arrayBuffer();
  // Use mammoth.js to extract text, or docx to parse
  const text = await extractTextFromDocx(arrayBuffer);
  const result = await this.redactText(text);
  
  if (result.redacted) {
    // Create new document with redacted text
    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            children: [
              new TextRun(result.text)
            ]
          })
        ]
      }]
    });
    
    const buffer = await Packer.toBuffer(doc);
    return {
      content: buffer,
      filename: file.name.replace(/\.(docx?|doc)$/, '_redacted.docx'),
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      redacted: true
    };
  }
  
  return {
    content: arrayBuffer,
    filename: file.name,
    type: file.type,
    redacted: false
  };
}
```

### For Excel Support

Install xlsx (SheetJS):
```bash
npm install xlsx
```

Then import in `redaction-manager.js`:
```javascript
import * as XLSX from 'xlsx';
```

Update the `_redactExcel` method:
```javascript
async _redactExcel(file) {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  
  let anyRedacted = false;
  
  // Iterate through all sheets
  workbook.SheetNames.forEach(sheetName => {
    const worksheet = workbook.Sheets[sheetName];
    const range = XLSX.utils.decode_range(worksheet['!ref']);
    
    // Iterate through all cells
    for (let row = range.s.r; row <= range.e.r; row++) {
      for (let col = range.s.c; col <= range.e.c; col++) {
        const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = worksheet[cellAddress];
        
        if (cell && cell.t === 's') { // String cell
          const result = await this.redactText(cell.v);
          if (result.redacted) {
            cell.v = result.text;
            anyRedacted = true;
          }
        }
      }
    }
  });
  
  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  
  return {
    content: wbout,
    filename: file.name.replace(/\.(xlsx?|xls)$/, '_redacted.xlsx'),
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    redacted: anyRedacted
  };
}
```

## Using in Chrome Extension

Since Chrome extensions can't use npm directly, you have options:

### Option 1: Bundle with Vite (Recommended)

Your project already uses Vite. Update `vite.config.js`:

```javascript
import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'src/sidepanel.html'),
        content: resolve(__dirname, 'src/content.js'),
        background: resolve(__dirname, 'src/background.js'),
        // Add lib entry points
        redactionManager: resolve(__dirname, 'src/lib/redaction-manager.js')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name].js',
      }
    }
  }
});
```

Then install and bundle:
```bash
npm install pdf-lib docx xlsx
npm run build
```

### Option 2: Use CDN Versions

Load libraries from CDN in your HTML files:

```html
<script src="https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>
```

Then update imports to use global variables:
```javascript
// Instead of: import { PDFDocument } from 'pdf-lib';
const PDFDocument = window.PDFLib.PDFDocument;
```

### Option 3: Vendor Libraries

Download library files and include them in your extension:

1. Download minified versions
2. Place in `src/vendor/` directory
3. Import in your files
4. Update `manifest.json` to include vendor files

## File Upload UI

The sidepanel now includes a file upload section:

1. **Choose File** button opens file picker
2. Accepts: `.pdf`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.html`, `.htm`, `.txt`
3. Shows processing status
4. Provides download link for redacted file

## Usage Flow

1. User enables redaction toggle
2. User adds redaction patterns (e.g., "email addresses")
3. User clicks "Choose File" and selects a file
4. Extension:
   - Validates file type
   - Extracts text/content
   - Applies AI-powered redaction
   - Generates redacted version
   - Provides download link

## Error Handling

The system gracefully handles:
- Unsupported file types
- Missing libraries (shows helpful error message)
- Redaction failures (falls back to pattern matching)
- Large files (shows processing status)

## Testing File Redaction

### Test with Plain Text
1. Create `test.txt` with content:
   ```
   My email is john@example.com
   Phone: 555-1234
   API Key: sk-abc123def456
   ```
2. Upload and verify redaction

### Test with HTML
1. Create `test.html`:
   ```html
   <!DOCTYPE html>
   <html>
   <body>
     <p>Contact: john@example.com</p>
     <p>Phone: 555-1234</p>
   </body>
   </html>
   ```
2. Upload and verify redaction in download

### Test Unsupported Formats
1. Try uploading PDF without library
2. Should see: "PDF redaction requires pdf-lib library"

## Performance Considerations

- **Text/HTML**: Instant processing
- **PDF**: Depends on page count and complexity
- **Word/Excel**: Depends on document size
- **Large files**: Show progress indicator

## Next Steps

1. Install required libraries based on your needs
2. Test with sample files
3. Consider adding progress bars for large files
4. Add batch processing support
5. Implement file preview before download

## API Compliance

All file processing uses the **same Prompt API** session as text redaction, ensuring:
- Consistent redaction logic
- Semantic understanding across all formats
- Efficient resource usage
- Single source of truth for patterns
