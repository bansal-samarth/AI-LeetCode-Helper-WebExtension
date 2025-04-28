// popup.js

// --- CONFIGURATION ---
// IMPORTANT: Replace with your actual Groq API Key.
// DO NOT share this key publicly or commit it to version control if distributing.
const GROQ_API_KEY = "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"; // <<<--- PASTE YOUR KEY HERE
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct'; // Or 'mixtral-8x7b-32768' etc.
// --- END CONFIGURATION ---

document.addEventListener('DOMContentLoaded', function() {
    const initialLoadingDiv = document.getElementById('initial-loading');
    const mainContentDiv = document.getElementById('main-content');
    const errorContainer = document.getElementById('error-container');
    const problemTitleEl = document.getElementById('problem-title');

    // Check if API key is set (basic check, you should replace the placeholder)
    if (GROQ_API_KEY === "YOUR_GROQ_API_KEY_HERE" || !GROQ_API_KEY) {
        showError("API Key not configured. Please edit popup.js and add your Groq API key.");
        initialLoadingDiv.style.display = 'none';
        return;
    }

    // Get current tab and process
    getCurrentTab();

    // --- Helper Functions ---

    function getCurrentTab() {
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (chrome.runtime.lastError) {
                showError(`Error getting current tab: ${chrome.runtime.lastError.message}`);
                initialLoadingDiv.style.display = 'none';
                return;
            }
            if (!tabs || tabs.length === 0) {
                showError("Could not identify the active tab.");
                initialLoadingDiv.style.display = 'none';
                return;
            }

            const currentUrl = tabs[0].url;
            const problemInfo = extractProblemInfo(currentUrl);

            if (problemInfo) {
                initialLoadingDiv.style.display = 'none';
                mainContentDiv.style.display = 'block';
                problemTitleEl.textContent = problemInfo.title;
                setupUI(problemInfo);
            } else {
                showError("Not a recognized LeetCode problem page. Please navigate to a problem page (e.g., leetcode.com/problems/...).");
                initialLoadingDiv.style.display = 'none';
            }
        });
    }

    function extractProblemInfo(url) {
        const problemRegex = /leetcode\.com\/problems\/([a-zA-Z0-9-]+)[\/?]?/; // Improved regex
        const match = url.match(problemRegex);

        if (match && match[1]) {
            const problemSlug = match[1];
            const title = formatProblemTitle(problemSlug);
            return {
                problemSlug: problemSlug, // Keep the slug for potential future use
                title: title,
                url: url // Keep original URL if needed later
            };
        }
        return null;
    }

    function formatProblemTitle(problemSlug) {
        return problemSlug
            .split('-')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
    }

    function showError(message) {
        errorContainer.innerHTML = `<div class="error">${message}</div>`;
        errorContainer.style.display = 'block';
        // Optionally hide main content on critical errors
        mainContentDiv.style.display = 'none';
    }

    function formatResponse(text) {
        if (!text) return ''; // Handle empty input

        // --- Cleaning Steps ---
        // 1. Remove weird characters (like Â often caused by encoding issues)
        let cleanedText = text.replace(/Â/g, '');

        // 2. Normalize whitespace: replace tabs with spaces, multiple spaces with single
        cleanedText = cleanedText.replace(/\t/g, ' ');
        cleanedText = cleanedText.replace(/ +/g, ' ');

        // 3. Trim leading/trailing whitespace from the whole text and individual lines
        cleanedText = cleanedText.trim();
        cleanedText = cleanedText.split('\n').map(line => line.trim()).join('\n');

        // --- Formatting Steps ---
        let html = cleanedText
            // 1. Handle Markdown lists (simple conversion: * or - or num. becomes list item)
            .replace(/^(\s*(\*|-|\d+\.)\s+)/gm, '<li>') // Start list items

            // 2. Bold and Italics
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<em>$1</em>')

            // 3. Code blocks and inline code
            .replace(/```([\s\S]*?)```/g, (match, code) => `<pre><code>${code.trim()}</code></pre>`)
            .replace(/`([^`]+)`/g, '<code>$1</code>')

            // 4. Convert remaining newlines to <br>, but be careful around <pre> and <li>
            .split('\n')
            .map((line, index, arr) => {
                // Don't add <br> inside <pre> (handled by <pre> tag itself)
                if (line.includes('<pre>') || line.includes('</pre>')) return line;
                // Add closing </li> if the next line isn't also a list item (or it's the last line)
                if (line.startsWith('<li>') && (index === arr.length - 1 || !arr[index + 1].match(/^(\s*(\*|-|\d+\.)\s+)/))) {
                    return line + '</li>';
                }
                // If it's a list item, don't add <br> after it
                if (line.startsWith('<li>')) {
                    return line;
                }
                // If it's the end of a code block, don't add br
                if (index > 0 && arr[index-1].includes('</pre>')) return line;
                // Otherwise, treat newline as paragraph break if line isn't empty
                return line.trim() === '' ? '' : line + '<br>';
            })
            .join('');

        // Wrap list items in a <ul> if detected
        if (html.startsWith('<li>')) {
            let listEndIndex = html.lastIndexOf('</li>');
            if (listEndIndex > -1) {
                html = '<ul>' + html.substring(0, listEndIndex + 5) + '</ul>' + html.substring(listEndIndex + 5);
            } else {
                html = '<ul>' + html + '</ul>'; // Fallback
            }
        }

        // Remove empty <br> tags that might have been added
        html = html.replace(/<br>\s*<br>/g, '<br>'); // Consolidate multiple breaks
        html = html.replace(/^<br>|<br>$/g, ''); // Remove leading/trailing breaks

        return html;
    }

    // --- UI Setup and Event Listeners ---

    function setupUI(problemInfo) {
        // Mark the first section as active
        document.querySelector('.section').classList.add('active');
        
        // 1. Fetch Initial Data: Optimal Complexity
        fetchAndDisplay({
            problemTitle: problemInfo.title,
            prompt: `Analyze the LeetCode problem "${problemInfo.title}". Provide ONLY the expected OPTIMAL Time Complexity and OPTIMAL Space Complexity. Be extremely concise (e.g., "Time: O(N log N), Space: O(N)"). Do not include explanations, examples, or any other text.`,
            targetElementId: 'complexity-content',
            buttonElementId: null, // No button for initial load
            completeCallback: function() {
                document.querySelector('.section').classList.add('completed');
            }
        });

        // 2. Setup Button Listeners
        setupButtonListener('btn-show-approaches', 'approaches-content', problemInfo,
            `List the common approaches (including brute-force if applicable) to solve the LeetCode problem "${problemInfo.title}". For each approach, briefly state its core idea and its Time and Space Complexity. Be concise.`
        );

        setupButtonListener('btn-show-pitfalls', 'pitfalls-content', problemInfo,
            `What are the common pitfalls, tricky edge cases, or potential bugs developers encounter when solving the LeetCode problem "${problemInfo.title}"? List them concisely.`
        );

        setupButtonListener('btn-show-pseudocode', 'pseudocode-content', problemInfo,
            `Provide a high-level pseudocode outline for the OPTIMAL solution to the LeetCode problem "${problemInfo.title}". Focus on the logic flow, key data structures, and essential steps. Do NOT provide full implementation code in any specific language. Use standard pseudocode conventions.`
        );

        setupButtonListener('btn-show-prereqs', 'prereqs-content', problemInfo,
            `What prerequisite knowledge or concepts should a learner ideally possess before attempting the LeetCode problem "${problemInfo.title}"? List the topics (e.g., "Basic recursion", "Understanding of Big O notation", "Hash map operations"). Keep the list concise.`
        );
    }

    function setupButtonListener(buttonId, contentId, problemInfo, prompt) {
        const button = document.getElementById(buttonId);
        const contentDiv = document.getElementById(contentId);
        const section = button.closest('.section');

        if (!button || !contentDiv) {
            console.error(`Error setting up listener: Missing element for ${buttonId} or ${contentId}`);
            return;
        }

        button.addEventListener('click', () => {
            // Add loading indicator with animation
            contentDiv.style.display = 'block';
            contentDiv.innerHTML = '<div class="loading">Fetching data</div>';
            button.disabled = true;
            
            // Add progress indicator
            const progressIndicator = document.createElement('div');
            progressIndicator.className = 'progress-indicator';
            button.after(progressIndicator);
            
            // Mark section as active
            document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
            section.classList.add('active');

            fetchAndDisplay({
                problemTitle: problemInfo.title,
                prompt: prompt,
                targetElementId: contentId,
                buttonElementId: buttonId,
                completeCallback: function() {
                    // Remove progress indicator when done
                    progressIndicator.remove();
                    section.classList.add('completed');
                }
            });
        });
    }

    // --- API Call Function ---

    async function fetchAndDisplay({ problemTitle, prompt, targetElementId, buttonElementId, completeCallback }) {
        const targetElement = document.getElementById(targetElementId);
        if (!targetElement) {
            console.error(`Target element ${targetElementId} not found.`);
            return;
        }

        try {
            const response = await fetch(GROQ_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${GROQ_API_KEY}`
                },
                body: JSON.stringify({
                    model: GROQ_MODEL,
                    messages: [
                        {
                            role: 'system',
                            content: `You are an expert LeetCode coach. Provide concise, accurate, and helpful information about the problem. Avoid revealing the full solution unless explicitly asked for pseudocode. Focus on concepts, approaches, complexities, and pitfalls. For the problem "${problemTitle}".`
                        },
                        {
                            role: 'user',
                            content: prompt
                        }
                    ],
                    max_tokens: 1024,
                    temperature: 0.3
                })
            });

            if (!response.ok) {
                let errorMsg = `HTTP error! Status: ${response.status}`;
                try {
                    const errorData = await response.json();
                    errorMsg += ` - ${errorData.error?.message || 'Unknown API error'}`;
                } catch (e) { /* Ignore parsing error */ }
                throw new Error(errorMsg);
            }

            const data = await response.json();

            if (data.choices && data.choices.length > 0 && data.choices[0].message) {
                const analysis = data.choices[0].message.content;
                targetElement.innerHTML = formatResponse(analysis.trim());
                
                // Execute callback if provided
                if (typeof completeCallback === 'function') {
                    completeCallback();
                }
            } else {
                throw new Error("Invalid response structure from API.");
            }

        } catch (error) {
            console.error(`Error fetching data for ${targetElementId}:`, error);
            targetElement.innerHTML = `<div class="error">Error: ${error.message}. Check console for details.</div>`;
            
            // Re-enable button only if there was an error and a button ID was provided
            if (buttonElementId) {
                const button = document.getElementById(buttonElementId);
                if(button) button.disabled = false;
            }
        }
    }
});