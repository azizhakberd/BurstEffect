/**
 * @name BurstEffect
 * @author KKK
 * @description Creates a brief highlight effect around messages sent in chat.
 * @version 1.0.0
 */

const HIGHLIGHT_DURATION = 1300;

module.exports = class HighlightSentMessage {
    constructor(meta) {
        this.api = new BdApi(meta.name);
        this.handleMessageCreate = this.handleMessageCreate.bind(this);
        this.applyActiveHighlights = this.applyActiveHighlights.bind(this);
        this.activeHighlights = new Map();
        this.sparkleLayers = new Map();
    }

    start() {
        const { Webpack, DOM, Patcher } = this.api;

        // 1. Inject the message effects
        DOM.addStyle(`
            @keyframes bd-message-sparkle-burst {
                0% {
                    opacity: 0;
                    transform: translate(-50%, -50%) scale(0.25) rotate(var(--start-rotation));
                }
                15% {
                    opacity: 1;
                    transform: translate(-50%, -50%) scale(1) rotate(var(--start-rotation));
                }
                100% {
                    opacity: 0;
                    transform: translate(-50%, -50%) translate(var(--sparkle-x), var(--sparkle-y)) scale(0.35) rotate(var(--end-rotation));
                }
            }

            @keyframes bd-other-highlight {
                0% {
                    box-shadow: inset 0 0 0 0.0625rem rgba(255, 255, 255, 0.25);
                    background-color: rgba(255, 255, 255, 0.04);
                }
                100% {
                    box-shadow: inset 0 0 0 0.0625rem transparent;
                    background-color: transparent;
                }
            }

            @keyframes bd-sent-highlight {
                0% {
                    outline-color: #ea4b1f;
                    background-color: rgba(242, 88, 237, 0.12);
                }
                100% {
                    outline-color: transparent;
                    background-color: transparent;
                }
            }

            .bd-message-sparkle-layer {
                position: fixed;
                inset: 0;
                overflow: visible;
                pointer-events: none;
                z-index: 9999;
            }

            .bd-message-sparkle {
                position: absolute;
                font-size: 1.5rem;
                font-weight: 700;
                line-height: 1;
                color: #f73838;
                text-shadow: 0 0 0.375rem rgba(206, 40, 126, 0.7);
                animation: bd-message-sparkle-burst ${HIGHLIGHT_DURATION}ms ease-out forwards;
                will-change: opacity, transform;
            }

            .bd-sent-message-flash {
                outline: 0.125rem solid transparent;
                outline-offset: -0.125rem;
                border-radius: 0.375rem;
                animation: bd-sent-highlight var(--bd-highlight-duration, ${HIGHLIGHT_DURATION}ms) ease-out forwards;
            }

            .bd-other-message-flash {
                animation: bd-other-highlight var(--bd-highlight-duration, ${HIGHLIGHT_DURATION}ms) ease-out forwards;
                border-radius: 0.375rem;
            }
        `);

        // 2. Get Discord's Dispatcher and current user store
        this.Dispatcher = Webpack.getByKeys("dispatch", "register", {
            searchExports: true
        });
        this.UserStore = Webpack.getStore("UserStore");

        // 3. Observe dispatched actions for newly created messages
        if (!this.Dispatcher) {
            this.api.UI.showToast("Could not find Discord's message dispatcher.", { type: "error" });
            return;
        }

        Patcher.after(this.Dispatcher, "dispatch", (_instance, args) => {
            if (args[0]?.type === "MESSAGE_CREATE") {
                this.handleMessageCreate(args[0]);
            }
        });

        this.domObserver = new MutationObserver(this.applyActiveHighlights);
        this.domObserver.observe(document.body, { childList: true, subtree: true });
    }

    handleMessageCreate(event) {
        const currentUser = this.UserStore?.getCurrentUser();
        const message = event?.message ?? event;
        const isOptimistic = event?.optimistic === true
            || message?.optimistic === true
            || message?.state === "SENDING";
        const isOwnMessage = message?.author?.id === currentUser?.id;

        if (
            !currentUser
            || !message?.id
            || !message.author?.id
            || isOptimistic
        ) return;

        const flashClass = isOwnMessage
            ? "bd-sent-message-flash"
            : "bd-other-message-flash";
        const channelId = event.channelId ?? event.channel_id ?? message.channel_id ?? message.channelId;
        if (!channelId) return;

        const key = `${channelId}:${message.id}`;
        if (this.activeHighlights.has(key)) return;

        const highlight = {
            key,
            elementId: `chat-messages-${channelId}-${message.id}`,
            flashClass,
            expiresAt: Date.now() + HIGHLIGHT_DURATION,
            elements: new Set(),
            sparklesCreated: false,
            timer: null
        };
        highlight.timer = setTimeout(() => this.clearHighlight(key, highlight), HIGHLIGHT_DURATION);
        this.activeHighlights.set(key, highlight);
        this.applyHighlight(highlight);
    }

    applyActiveHighlights() {
        for (const highlight of this.activeHighlights.values()) {
            this.applyHighlight(highlight);
        }
    }

    applyHighlight(highlight) {
        const remaining = highlight.expiresAt - Date.now();
        if (remaining <= 0) return;

        const element = document.getElementById(highlight.elementId);
        if (!element || (highlight.elements.has(element) && element.classList.contains(highlight.flashClass))) return;

        if (highlight.flashClass === "bd-sent-message-flash" && !highlight.sparklesCreated) {
            this.createSparkles(element);
            highlight.sparklesCreated = true;
        }

        highlight.elements.add(element);
        element.classList.remove("bd-sent-message-flash", "bd-other-message-flash");
        element.style.setProperty("--bd-highlight-duration", `${remaining}ms`);
        element.classList.add(highlight.flashClass);
    }

    clearHighlight(key, highlight) {
        if (this.activeHighlights.get(key) !== highlight) return;
        clearTimeout(highlight.timer);
        this.activeHighlights.delete(key);
        for (const element of highlight.elements) {
            element.classList.remove("bd-sent-message-flash", "bd-other-message-flash");
            element.style.removeProperty("--bd-highlight-duration");
        }
    }

    createSparkles(element) {
        const bounds = element.getBoundingClientRect();
        const layer = document.createElement("div");
        layer.className = "bd-message-sparkle-layer";
        layer.setAttribute("aria-hidden", "true");

        const shapes = ["+", "-", "O"];
        for (let index = 0; index < 12; index++) {
            const angle = Math.random() * Math.PI * 2;
            const distance = 30 + Math.random() * 65;
            const sparkle = document.createElement("span");
            sparkle.className = "bd-message-sparkle";
            sparkle.textContent = shapes[index % shapes.length];
            sparkle.style.left = `${bounds.left + Math.random() * bounds.width}px`;
            sparkle.style.top = `${bounds.top + Math.random() * bounds.height}px`;
            sparkle.style.setProperty("--sparkle-x", `${Math.cos(angle) * distance}px`);
            sparkle.style.setProperty("--sparkle-y", `${Math.sin(angle) * distance}px`);
            sparkle.style.setProperty("--start-rotation", `${Math.random() * 360}deg`);
            sparkle.style.setProperty("--end-rotation", `${Math.random() * 720 - 360}deg`);
            layer.appendChild(sparkle);
        }

        document.body.appendChild(layer);
        const timer = setTimeout(() => {
            layer.remove();
            this.sparkleLayers.delete(layer);
        }, HIGHLIGHT_DURATION);
        this.sparkleLayers.set(layer, timer);
    }

    stop() {
        // Unsubscribe from events, remove injected CSS, and clean up classes
        this.api.Patcher.unpatchAll();
        this.domObserver?.disconnect();
        for (const [key, highlight] of this.activeHighlights) {
            clearTimeout(highlight.timer);
            this.clearHighlight(key, highlight);
        }
        this.api.DOM.removeStyle();
        document.querySelectorAll(".bd-sent-message-flash, .bd-other-message-flash").forEach((el) => {
            el.classList.remove("bd-sent-message-flash", "bd-other-message-flash");
            el.style.removeProperty("--bd-highlight-duration");
        });
        for (const [layer, timer] of this.sparkleLayers ?? []) {
            clearTimeout(timer);
            layer.remove();
        }
        this.sparkleLayers?.clear();
    }
};
