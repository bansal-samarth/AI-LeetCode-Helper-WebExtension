// popup.js - Improved LeetCode Prep Assistant

// --- CONSTANTS & CONFIGURATION ---
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'llama3-8b-8192'; // Default faster model
const MAX_CHAT_HISTORY = 8; // Keep last 8 messages for context (user + AI = 2 exchanges)
const STORAGE_KEY = 'leetcode_prep_assistant'; // Storage key for settings

// --- HELPER FUNCTIONS ---

// Save settings to Chrome storage
function saveSettings(settings) {
    return new Promise((resolve, reject) => {
        chrome.storage.sync.set({ [STORAGE_KEY]: settings }, () => {
            if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
            } else {
                resolve();
            }
        });
    });
}

// Load settings from Chrome storage
function loadSettings() {
    return new Promise((resolve, reject) => {
        chrome.storage.sync.get([STORAGE_KEY], (result) => {
            if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
            } else {
                resolve(result[STORAGE_KEY] || {});
            }
        });
    });
}

// Format problem title from slug
function formatProblemTitle(slug) {
    return slug
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

// Extract problem info from URL
function extractProblemInfo(url) {
    const problemRegex = /leetcode\.com\/problems\/([a-zA-Z0-9-]+)[\/?]?/;
    const match = url.match(problemRegex);

    if (match && match[1]) {
        const problemSlug = match[1];
        const title = formatProblemTitle(problemSlug);
        return {
            slug: problemSlug,
            title: title,
            url: url
        };
    }
    return null;
}

// Show error message
function showError(message, dismissable = false) {
    const errorContainer = document.getElementById('error-container');
    const errorIcon = '<i class="fas fa-exclamation-circle"></i>';
    
    errorContainer.innerHTML = `<div class="error-content">${errorIcon} ${message}</div>`;
    if (dismissable) {
        const dismissBtn = document.createElement('button');
        dismissBtn.innerHTML = '<i class="fas fa-times"></i>';
        dismissBtn.className = 'dismiss-error';
        dismissBtn.onclick = () => { errorContainer.style.display = 'none'; };
        errorContainer.querySelector('.error-content').appendChild(dismissBtn);
    }
    
    errorContainer.style.display = 'block';
    return errorContainer;
}

// Show success message temporarily
function showSuccess(message, duration = 3000) {
    const existingSuccess = document.querySelector('.success-message');
    if (existingSuccess) {
        existingSuccess.remove();
    }
    
    const successDiv = document.createElement('div');
    successDiv.className = 'success-message';
    successDiv.innerHTML = `<i class="fas fa-check-circle"></i> ${message}`;
    
    document.body.appendChild(successDiv);
    
    setTimeout(() => {
        successDiv.style.opacity = '0';
        setTimeout(() => successDiv.remove(), 300);
    }, duration);
}

// Escape HTML to prevent XSS
function escapeHTML(html) {
    const div = document.createElement('div');
    div.textContent = html;
    return div.innerHTML;
}

// Copy text to clipboard
async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (err) {
        console.error('Failed to copy: ', err);
        return false;
    }
}

// Add copy buttons to code blocks
function addCopyButtonsToCodeBlocks() {
    document.querySelectorAll('pre').forEach(pre => {
        if (pre.querySelector('.copy-button')) return; // Already has button
        
        const button = document.createElement('button');
        button.className = 'copy-button';
        button.innerHTML = '<i class="fas fa-copy"></i>';
        button.title = 'Copy code';
        
        button.addEventListener('click', async () => {
            const code = pre.querySelector('code').textContent;
            const success = await copyToClipboard(code);
            
            if (success) {
                const originalText = button.innerHTML;
                button.innerHTML = '<i class="fas fa-check"></i>';
                button.style.backgroundColor = 'var(--success-bg)';
                button.style.color = 'var(--success-text)';
                
                setTimeout(() => {
                    button.innerHTML = originalText;
                    button.style.backgroundColor = '';
                    button.style.color = '';
                }, 1500);
            }
        });
        
        pre.appendChild(button);
    });
}

// Scroll chat to bottom
function scrollToChatBottom() {
    const chatHistory = document.getElementById('chat-history');
    chatHistory.scrollTop = chatHistory.scrollHeight;
}

// --- MAIN APPLICATION CLASS ---
class LeetCodeAssistant {
    constructor() {
        this.currentProblemInfo = null;
        this.isLoading = false;
        this.chatMessages = [];
        this.apiKey = null;
        this.model = DEFAULT_MODEL;
        this.isApiConfigured = false;
        
        // Initialize DOM references
        this.domElements = {
            initialLoadingDiv: document.getElementById('initial-loading'),
            mainContentDiv: document.getElementById('main-content'),
            apiSetupDiv: document.getElementById('api-setup'),
            errorContainer: document.getElementById('error-container'),
            problemTitleEl: document.getElementById('problem-title'),
            problemLinkEl: document.getElementById('problem-link'),
            tabNav: document.querySelector('.tab-nav'),
            tabContentContainer: document.querySelector('.tab-content-container'),
            chatForm: document.getElementById('chat-form'),
            chatInput: document.getElementById('chat-input'),
            chatSubmitButton: document.getElementById('chat-submit-button'),
            chatHistoryDiv: document.getElementById('chat-history'),
            dynamicProblemTitles: document.querySelectorAll('.dynamic-problem-title'),
            optionsButton: document.getElementById('options-button'),
            apiKeyForm: document.getElementById('api-key-form'),
            apiKeyInput: document.getElementById('api-key-input'),
            toggleApiKey: document.getElementById('toggle-api-key'),
            modelSelect: document.getElementById('model-select')
        };
        
        // Bind methods to maintain 'this' context
        this.handleTabClick = this.handleTabClick.bind(this);
        this.handleChatSubmit = this.handleChatSubmit.bind(this);
        this.getCurrentTabAndSetup = this.getCurrentTabAndSetup.bind(this);
        this.handleApiKeySubmit = this.handleApiKeySubmit.bind(this);
        this.toggleApiKeyVisibility = this.toggleApiKeyVisibility.bind(this);
        this.handleOptionsClick = this.handleOptionsClick.bind(this);
        
        // Initialize event listeners
        this.setupEventListeners();
    }
    
    // Setup all event listeners
    setupEventListeners() {
        this.domElements.tabNav.addEventListener('click', this.handleTabClick);
        this.domElements.chatForm.addEventListener('submit', this.handleChatSubmit);
        this.domElements.apiKeyForm.addEventListener('submit', this.handleApiKeySubmit);
        this.domElements.toggleApiKey.addEventListener('click', this.toggleApiKeyVisibility);
        this.domElements.optionsButton.addEventListener('click', this.handleOptionsClick);
    }
    
    // Initialize the application
    async initialize() {
        try {
            // Load settings from storage
            const settings = await loadSettings();
            this.apiKey = settings.apiKey || null;
            this.model = settings.model || DEFAULT_MODEL;
            
            // Update model selection in UI
            this.domElements.modelSelect.value = this.model;
            
            // Check if API key is configured
            this.isApiConfigured = !!this.apiKey;
            
            if (this.isApiConfigured) {
                // If API key exists, proceed to get current tab
                this.getCurrentTabAndSetup();
            } else {
                // Show API setup screen
                this.showApiSetup();
            }
        } catch (error) {
            console.error('Initialization error:', error);
            this.domElements.initialLoadingDiv.style.display = 'none';
            showError(`Failed to initialize: ${error.message}`);
        }
    }
    
    // Show API setup screen
    showApiSetup() {
        this.domElements.initialLoadingDiv.style.display = 'none';
        this.domElements.mainContentDiv.style.display = 'none';
        this.domElements.apiSetupDiv.style.display = 'block';
    }
    
    // Handle API key form submission
    async handleApiKeySubmit(event) {
        event.preventDefault();
        
        const apiKey = this.domElements.apiKeyInput.value.trim();
        const model = this.domElements.modelSelect.value;
        
        if (!apiKey) {
            showError('Please enter a valid Groq API key.');
            return;
        }
        
        // Simple validation
        if (!apiKey.startsWith('gsk_') || apiKey.length < 10) {
            showError('API key format is invalid. It should start with "gsk_".');
            return;
        }
        
        try {
            // Save settings
            await saveSettings({
                apiKey,
                model
            });
            
            // Update instance variables
            this.apiKey = apiKey;
            this.model = model;
            this.isApiConfigured = true;
            
            // Show success message
            showSuccess('API key saved successfully!');
            
            // Hide API setup and proceed
            this.domElements.apiSetupDiv.style.display = 'none';
            this.getCurrentTabAndSetup();
        } catch (error) {
            console.error('Failed to save API key:', error);
            showError('Failed to save API key. Please try again.');
        }
    }
    
    // Toggle API key visibility
    toggleApiKeyVisibility() {
        const input = this.domElements.apiKeyInput;
        const icon = this.domElements.toggleApiKey.querySelector('i');
        
        if (input.type === 'password') {
            input.type = 'text';
            icon.className = 'fas fa-eye-slash';
        } else {
            input.type = 'password';
            icon.className = 'fas fa-eye';
        }
    }
    
    // Handle options button click
    handleOptionsClick() {
        // If we're showing main content, show API setup
        if (this.domElements.mainContentDiv.style.display !== 'none') {
            // Prefill the form with current values
            this.domElements.apiKeyInput.value = this.apiKey || '';
            this.domElements.modelSelect.value = this.model;
            
            this.domElements.mainContentDiv.style.display = 'none';
            this.domElements.apiSetupDiv.style.display = 'block';
        } else {
            // If we're showing API setup, go back to main content if it's available
            if (this.currentProblemInfo && this.isApiConfigured) {
                this.domElements.apiSetupDiv.style.display = 'none';
                this.domElements.mainContentDiv.style.display = 'flex';
            }
        }
    }
    
    // Get current tab info and setup UI
    getCurrentTabAndSetup() {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (chrome.runtime.lastError) {
                showError(`Error getting current tab: ${chrome.runtime.lastError.message}`);
                this.domElements.initialLoadingDiv.style.display = 'none';
                return;
            }
            
            if (!tabs || tabs.length === 0 || !tabs[0].url) {
                showError("Could not identify the active tab or its URL.");
                this.domElements.initialLoadingDiv.style.display = 'none';
                return;
            }
            
            const problemInfo = extractProblemInfo(tabs[0].url);
            
            if (problemInfo) {
                this.currentProblemInfo = problemInfo;
                this.domElements.initialLoadingDiv.style.display = 'none';
                this.domElements.mainContentDiv.style.display = 'flex';
                
                // Update problem title and link
                this.domElements.problemTitleEl.textContent = problemInfo.title;
                this.domElements.problemLinkEl.href = problemInfo.url;
                
                // Update all dynamic title elements
                this.domElements.dynamicProblemTitles.forEach(el => {
                    el.textContent = problemInfo.title;
                });
                
                // Reset chat for new problem
                this.resetChat();
                
                // Fetch content for the initial active tab
                this.fetchDataForTab('complexity');
            } else {
                showError("Not a recognized LeetCode problem page. Please navigate to a problem on leetcode.com/problems/...");
                this.domElements.initialLoadingDiv.style.display = 'none';
            }
        });
    }
    
    // Handle tab click
    handleTabClick(event) {
        if (event.target.matches('.tab-button') && !event.target.classList.contains('active')) {
            const targetTab = event.target.dataset.tab;
            
            // Update active button state
            this.domElements.tabNav.querySelector('.tab-button.active')?.classList.remove('active');
            event.target.classList.add('active');
            
            // Update active content pane
            this.domElements.tabContentContainer.querySelector('.tab-content.active')?.classList.remove('active');
            const targetContent = document.getElementById(`${targetTab}-content`);
            
            if (targetContent) {
                targetContent.classList.add('active');
                
                // Fetch data only if it hasn't been loaded yet
                if (!targetContent.dataset.loaded && targetTab !== 'ask') {
                    this.fetchDataForTab(targetTab);
                }
                
                // Scroll chat to bottom if switching to Ask tab
                if (targetTab === 'ask') {
                    scrollToChatBottom();
                }
            } else {
                console.error(`Content pane for tab "${targetTab}" not found.`);
            }
        }
    }
    
    // Handle chat form submission
    async handleChatSubmit(event) {
        event.preventDefault();
        
        if (this.isLoading || !this.domElements.chatInput.value.trim()) return;
        
        const userMessage = this.domElements.chatInput.value.trim();
        this.domElements.chatInput.value = '';
        this.setLoadingState(true);
        this.addChatMessage('user', userMessage);
        
        try {
            const prompt = `Regarding the LeetCode problem "${this.currentProblemInfo.title}", the user asks: "${userMessage}". Provide a helpful and concise answer. Avoid just repeating previous information unless clarification is explicitly requested.`;
            
            const systemPrompt = `You are an expert LeetCode coach assisting with the problem "${this.currentProblemInfo.title}". Answer user questions accurately and concisely. Assume the user has some basic DSA knowledge. Use Markdown for formatting, especially for code snippets if relevant (use backticks \`). Keep answers focused on the specific question.`;
            
            // Add current user message to history for the API call
            const currentChatHistory = [...this.chatMessages, { role: 'user', content: userMessage }];
            
            // Keep history bounded
            while (currentChatHistory.length > MAX_CHAT_HISTORY) {
                currentChatHistory.shift();
            }
            
            // Show thinking indicator
            const thinkingIndicator = document.createElement('div');
            thinkingIndicator.className = 'ai-message thinking';
            thinkingIndicator.textContent = 'Thinking...';
            this.domElements.chatHistoryDiv.appendChild(thinkingIndicator);
            scrollToChatBottom();
            
            const response = await this.fetchGroqApi(systemPrompt, prompt, currentChatHistory.slice(0, -1)); // Send history without current message
            
            // Remove thinking indicator
            thinkingIndicator.remove();
            
            this.addChatMessage('assistant', response);
        } catch (error) {
            console.error("Chat API error:", error);
            this.addChatMessage('assistant', `Sorry, I encountered an error: ${error.message}. Please try again.`);
            // Don't add error to chat history context
        } finally {
            this.setLoadingState(false);
            scrollToChatBottom();
        }
    }
    
    // Get prompt for specific tab
    getPromptForTab(tabName) {
        if (!this.currentProblemInfo) return null;
        const title = this.currentProblemInfo.title;
        
        switch (tabName) {
            case 'complexity':
                return `Analyze the LeetCode problem "${title}". Provide ONLY the expected OPTIMAL Time Complexity and OPTIMAL Space Complexity. Be extremely concise (e.g., "Optimal Time: O(N log N)\nOptimal Space: O(N)"). Do not include explanations, examples, or any other text unless the complexity varies significantly based on approach (then briefly mention).`;
            case 'approaches':
                return `List the common approaches (including brute-force if applicable) to solve the LeetCode problem "${title}". For each approach:\n1. Briefly state its core idea.\n2. State its Time and Space Complexity.\nUse Markdown lists. Be concise but insightful.`;
            case 'pitfalls':
                return `What are the common pitfalls, tricky edge cases, or potential bugs developers encounter when solving the LeetCode problem "${title}"? List them concisely using Markdown. Focus on things easily missed.`;
            case 'pseudocode':
                return `Provide a high-level pseudocode outline for the OPTIMAL solution to the LeetCode problem "${title}". Focus on the logic flow, key data structures, and essential steps. Do NOT provide full implementation code in any specific language. Use standard pseudocode conventions within a Markdown code block (\`\`\`pseudocode ... \`\`\`). Explain very complex lines briefly with comments if needed.`;
            case 'prereqs':
                return `What prerequisite Data Structures, Algorithms, or core concepts are most important for solving the LeetCode problem "${title}"? List the key topics concisely using Markdown (e.g., "* Hash Maps\n* Sliding Window\n* Big O Notation").`;
            default:
                console.warn(`No prompt defined for tab: ${tabName}`);
                return null;
        }
    }
    
    // Fetch data for specific tab
    async fetchDataForTab(tabName) {
        const prompt = this.getPromptForTab(tabName);
        const contentDiv = document.getElementById(`${tabName}-content`);
        const targetElement = contentDiv?.querySelector('.content-area');
        
        if (!prompt || !targetElement || this.isLoading) {
            if (this.isLoading) console.log("Already loading, skipping request for", tabName);
            return;
        }
        
        this.setLoadingState(true);
        targetElement.innerHTML = ''; // Clear previous content
        targetElement.classList.add('loading'); // Show loading indicator
        
        try {
            const systemPrompt = `You are an expert LeetCode coach providing specific information about the problem "${this.currentProblemInfo.title}". Be concise, accurate, and directly answer the user's implicit request based on the section they clicked. Use Markdown for formatting.`;
            const response = await this.fetchGroqApi(systemPrompt, prompt);
            
            this.displayFormattedResponse(targetElement, response);
            contentDiv.dataset.loaded = 'true'; // Mark as loaded
            
        } catch (error) {
            console.error(`Error fetching data for ${tabName}:`, error);
            targetElement.innerHTML = `<div class="error-message"><i class="fas fa-exclamation-triangle"></i> Error: ${error.message}</div>`;
            contentDiv.dataset.loaded = 'false'; // Allow refetch on error
        } finally {
            targetElement.classList.remove('loading'); // Remove loading indicator
            this.setLoadingState(false);
        }
    }
    
    // Fetch data from Groq API
    async fetchGroqApi(systemContent, userContent, history = []) {
        if (!this.apiKey) {
            throw new Error("API Key is missing. Please configure it in the settings.");
        }
        
        const messages = [
            { role: 'system', content: systemContent },
            ...history, // Add historical context if provided
            { role: 'user', content: userContent }
        ];
        
        try {
            const response = await fetch(GROQ_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.apiKey}`
                },
                body: JSON.stringify({
                    model: this.model,
                    messages: messages,
                    max_tokens: 1500,
                    temperature: 0.3
                })
            });
            
            if (!response.ok) {
                let errorMsg = `API Error (${response.status})`;
                try {
                    const errorData = await response.json();
                    errorMsg += `: ${errorData.error?.message || response.statusText}`;
                } catch (e) { /* Ignore parsing error */ }
                
                if (response.status === 401) errorMsg += ". Check your API Key.";
                if (response.status === 429) errorMsg += ". Rate limited. Try again later.";
                
                throw new Error(errorMsg);
            }
            
            const data = await response.json();
            
            if (data.choices && data.choices.length > 0 && data.choices[0].message?.content) {
                return data.choices[0].message.content.trim();
            } else if (data.choices?.[0]?.finish_reason === 'length') {
                return data.choices[0].message.content.trim() + "\n\n...(Response truncated due to length limit)";
            } else {
                console.error("Invalid response structure:", data);
                throw new Error("Received invalid response structure from API.");
            }
        } catch (error) {
            throw error; // Re-throw to be handled by caller
        }
    }
    
    // Display formatted response with Markdown
    displayFormattedResponse(element, rawText) {
        try {
            // Use 'marked' library for Markdown parsing
            const html = marked.parse(rawText || '', { gfm: true, breaks: true, smartypants: true });
            element.innerHTML = html;
            
            // Apply syntax highlighting to code blocks
            element.querySelectorAll('pre code').forEach((block) => {
                hljs.highlightElement(block);
            });
            
            // Add copy buttons to code blocks
            addCopyButtonsToCodeBlocks();
            
        } catch (err) {
            console.error("Markdown parsing or highlighting error:", err);
            element.innerHTML = `<div class="error-message"><i class="fas fa-exclamation-triangle"></i> Failed to render response.</div>`;
        }
    }
    
    // Add chat message to history
    addChatMessage(role, message) {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add(role === 'user' ? 'user-message' : 'ai-message');
        
        try {
            // Parse markdown
            const htmlContent = marked.parse(message, { gfm: true, breaks: true, smartypants: true });
            messageDiv.innerHTML = htmlContent;
            
            // Add message to chat history using raw text
            this.chatMessages.push({ role: role, content: message });
            
            // Keep history bounded
            while (this.chatMessages.length > MAX_CHAT_HISTORY) {
                this.chatMessages.shift();
            }
            
            // Highlight code blocks
            messageDiv.querySelectorAll('pre code').forEach((block) => {
                hljs.highlightElement(block);
            });
            
            // Add copy buttons to any code blocks
            addCopyButtonsToCodeBlocks();
            
        } catch (err) {
            console.error("Chat message markdown error:", err);
            messageDiv.textContent = message; // Fallback to plain text
        }
        
        // Remove initial prompt if present
        const initialPrompt = this.domElements.chatHistoryDiv.querySelector('.ai-prompt');
        if (initialPrompt) initialPrompt.remove();
        
        this.domElements.chatHistoryDiv.appendChild(messageDiv);
        scrollToChatBottom();
    }
    
    // Reset chat history
    resetChat() {
        this.chatMessages = [];
        this.domElements.chatHistoryDiv.innerHTML = `
            <p class="ai-prompt">
                Ask a question about "<span class="dynamic-problem-title">
                ${this.currentProblemInfo?.title || 'the problem'}</span>"...
            </p>
        `;
    }
    
    // Set UI loading state
    setLoadingState(loading) {
        this.isLoading = loading;
        this.domElements.chatSubmitButton.disabled = loading;
        this.domElements.chatInput.disabled = loading;
        
        // Reflect loading state in UI
        if (loading) {
            this.domElements.chatSubmitButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        } else {
            this.domElements.chatSubmitButton.innerHTML = '<i class="fas fa-paper-plane"></i>';
        }
    }
}

// --- INITIALIZATION ---
document.addEventListener('DOMContentLoaded', function() {
    const app = new LeetCodeAssistant();
    app.initialize();
});