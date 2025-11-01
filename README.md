# Teleprompter - AI-Powered Chrome Extension

A Chrome extension that leverages built-in AI capabilities to provide intelligent browsing assistance, context-aware suggestions, and secure data redaction.

## What It Does

**Teleprompter** enhances your browsing experience by:

- **Browsing Activity Analysis**: Tracks and analyzes your browsing patterns to understand context
- **Local Data Storage**: All data is stored locally in your browser, ensuring privacy
- **Context-Aware Suggestions**: Provides intelligent prompts and suggestions based on your current activity
- **Auto Redaction**: Automatically redacts sensitive information inline as you browse
- **File Processing**: Processes files with sensitive content using local LLM, ensuring files containing sensitive text never leave your browser
- **Privacy-First**: Built with privacy in mind - no data is sent to external servers

## Features

- **Built-in AI Integration**: Uses Chrome's Prompt API with Gemini Nano for local AI processing
- **Zero External Dependencies**: All AI processing happens locally in your browser
- **Secure by Design**: Sensitive data never leaves your device
- **Contextual Intelligence**: Learns from your browsing patterns to provide better suggestions
- **File Redaction**: Process and redact sensitive information in files without uploading them

## Installation

See [installation.md](installation.md) for detailed setup instructions.

## Requirements

- Chrome browser (version 138+)
- Sufficient hardware resources (see installation guide)
- Enabled Prompt API flags

## Usage

1. Install the extension following the installation guide
2. The extension will automatically start analyzing your browsing context
3. Use the extension popup to access suggestions and redaction tools
4. Files can be processed through the side panel or content scripts

## Development

This extension is built with:

- Manifest V3
- Vite for bundling
- Chrome Extensions APIs
- Built-in AI APIs (Prompt API)

## Contributing

Contributions are welcome! Please see the installation guide for development setup.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Privacy

This extension processes all data locally and does not transmit any information to external servers. All AI processing uses Chrome's built-in models running on your device.