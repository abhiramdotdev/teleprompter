---
mode: agent
---
Following is the guide for setup

To use Tailwind CSS v4 in a Vite project (with CRXJS), configure everything directly in your main CSS file, not with a `tailwind.config.js`. You’ll use the new `@theme` block for any design tokens, and simply import the `@tailwindcss/vite` plugin in your Vite config for HMR and utility scanning. Here's the fully updated and condensed prompt for Copilot:

***

## Chrome Extension Boilerplate with CRXJS, HMR, Code Splitting, and Tailwind v4

Create a Chrome extension using Vite + CRXJS and Tailwind CSS v4. Requirements:

- **HMR:** Changes in `src` update `dist` automatically, including UI and content scripts
- **Code splitting:** Use ES6 modules with `import()` for lazy loading
- **Tailwind CSS v4:** Configure all design tokens and customizations via `@theme` in your CSS, no config file

### Project Structure

```
project-root/
├── src/
│   ├── manifest.json
│   ├── popup/
│   │   ├── index.html
│   │   ├── popup.js
│   │   └── popup.css
│   ├── content/
│   │   └── content.js
│   ├── background/
│   │   └── background.js
│   └── utils/
│       └── helper.js
├── vite.config.js
├── package.json
└── .gitignore
```

### Step-by-Step Setup

#### 1. Install Dependencies

```bash
npm create vite@latest my-extension -- --template vanilla
cd my-extension
npm install
npm install @crxjs/vite-plugin@latest -D
npm install tailwindcss@latest @tailwindcss/vite@latest -D
```

#### 2. Vite Configuration (`vite.config.js`)

```javascript
import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import manifest from './src/manifest.json';

export default defineConfig({
  plugins: [
    tailwindcss(),
    crx({ manifest })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) return 'vendor';
        }
      }
    }
  },
  server: {
    port: 5173,
    hmr: true
  }
});
```

#### 3. Manifest Example (`src/manifest.json`)

```json
{
  "manifest_version": 3,
  "name": "My Chrome Extension",
  "version": "1.0.0",
  "description": "Chrome extension with HMR, code splitting, and Tailwind v4",
  "action": {
    "default_popup": "src/popup/index.html"
  },
  "background": { 
    "service_worker": "src/background/background.js", 
    "type": "module" 
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["src/content/content.js"]
    }
  ],
  "permissions": ["activeTab", "storage"]
}
```

#### 4. Tailwind v4 CSS-First Setup (`src/popup/popup.css`)

```css
@import "tailwindcss";

@theme {
  --color-primary: oklch(0.65 0.18 250); /* custom color */
  --font-display: "Inter", sans-serif;
}

body {
  font-family: var(--font-display);
}
```
- Use `bg-primary` for your background color, `text-primary` for text, etc.[1][2][3][4]

#### 5. Script Examples

**Popup (`src/popup/popup.js`):**
```javascript
document.getElementById('action-btn').addEventListener('click', async () => {
  const { processData } = await import('../utils/helper.js');
  const result = processData('Hello from popup!');
  document.getElementById('output').textContent = result;
});
```

**Helper (`src/utils/helper.js`):**  
```javascript
export const processData = (input) => `Processed: ${input}`;
```

#### 6. Gitignore

```
node_modules/
dist/
.vite/
.DS_Store
```

#### 7. Development Workflow

- `npm run dev` to start the server with HMR for all extension modules
- Use `@import "tailwindcss"` and `@theme { ... }` in your CSS for all customizations
- No `tailwind.config.js` or PostCSS config needed

***

**HMR:** Provided by CRXJS.  
**Code splitting:** Via ES6 modules and manualChunks in Vite config.  
**Tailwind v4:** Pure CSS config via `@theme`—no JS config file; all tokens and custom utilities in CSS.[2][3][4][5][1]

This is the final prompt to use for generating a modern Chrome extension with the desired features.