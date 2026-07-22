import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AnalysisResult,
  ConversationMessage,
  DisplayRiskLevel,
} from "./types";

interface PhonePreviewProps {
  messages: ConversationMessage[];
  notification: AnalysisResult | null;
  onClear: () => void;
}

const NOTIFICATION_COPY: Record<
  DisplayRiskLevel,
  { title: string; message: string }
> = {
  Low: {
    title: "Low scam risk",
    message: "No major scam signals detected. Still verify through official channels.",
  },
  Medium: {
    title: "Suspicious message",
    message: "This message may be suspicious. Review the warning signs before responding.",
  },
  High: {
    title: "Scam warning",
    message: "Signs of a scam detected. Do not send money, codes, passwords, or personal information.",
  },
};

export function getDisplayRiskLevel(score: number): DisplayRiskLevel {
  if (score <= 30) return "Low";
  if (score <= 65) return "Medium";
  return "High";
}

function ChatBubble({ message }: { message: ConversationMessage }) {
  return (
    <article className="phone-message-group">
      <div className="incoming-bubble">{message.text}</div>
      <time>{message.timestamp}</time>
    </article>
  );
}

function IOSRiskNotification({
  result,
  onDismiss,
}: {
  result: AnalysisResult;
  onDismiss: () => void;
}) {
  const level = getDisplayRiskLevel(result.riskScore);
  const copy = NOTIFICATION_COPY[level];

  return (
    <button
      aria-label={`Dismiss ${level.toLowerCase()} risk notification`}
      className={`ios-risk-notification risk-${level.toLowerCase()}`}
      onClick={onDismiss}
      type="button"
    >
      <span className="ios-notification-icon" aria-hidden="true">
        {level === "Low" ? "✓" : "!"}
      </span>
      <span className="ios-notification-content">
        <span className="ios-notification-app">
          <strong>AI SCAM SHIELD</strong>
          <time>now</time>
        </span>
        <span className="ios-notification-title">{copy.title}</span>
        <span className="ios-notification-message">
          {result.riskScore}/100 · {copy.message}
        </span>
      </span>
    </button>
  );
}

export default function PhonePreview({
  messages,
  notification,
  onClear,
}: PhonePreviewProps) {
  const feedRef = useRef<HTMLDivElement>(null);
  const [notificationVisible, setNotificationVisible] = useState(false);
  const latestSender = messages.at(-1)?.sender || "Unknown Sender";
  const currentTime = useMemo(
    () =>
      new Intl.DateTimeFormat([], {
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date()),
    [messages.length],
  );

  useEffect(() => {
    setNotificationVisible(Boolean(notification));
  }, [notification?.sessionId]);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    feed.scrollTop = feed.scrollHeight;
  }, [messages]);

  return (
    <aside className="phone-preview-panel" aria-label="Simulated phone preview">
      <div className="phone-preview-copy">
        <span>Live phone preview</span>
        <h2>See the warning before you reply.</h2>
        <p>
          The phone displays the scanned text and receives an iOS-style safety
          notification when analysis completes.
        </p>
      </div>

      <div className="phone-shell">
        <div className="phone-frame">
          <div className="dynamic-island" aria-hidden="true" />
          <div className="phone-status-bar">
            <strong>{currentTime}</strong>
            <div aria-label="Phone status">
              <span className="cellular" />
              <span className="wifi">⌁</span>
              <span className="battery">
                <i />
              </span>
            </div>
          </div>

          {notification && notificationVisible && (
            <IOSRiskNotification
              result={notification}
              onDismiss={() => setNotificationVisible(false)}
            />
          )}

          <header className="messages-header">
            <button aria-label="Back to messages" type="button">
              ‹
            </button>
            <div className="sender-avatar" aria-hidden="true">
              {latestSender.charAt(0)}
            </div>
            <div>
              <strong>{latestSender}</strong>
              <small>Text Message</small>
            </div>
            {messages.length > 0 && (
              <button className="phone-clear" onClick={onClear} type="button">
                Clear
              </button>
            )}
          </header>

          <div className="phone-chat-feed" ref={feedRef}>
            <div className="conversation-date">Today {currentTime}</div>

            {messages.length === 0 ? (
              <div className="empty-phone-state">
                <span className="empty-shield">⌁</span>
                <strong>No message scanned yet</strong>
                <p>
                  Paste a suspicious text on the left. It will appear here after
                  the scan finishes.
                </p>
              </div>
            ) : (
              messages.map((message) => (
                <ChatBubble key={message.id} message={message} />
              ))
            )}
          </div>

          <div className="phone-compose">
            <button aria-label="Add attachment" type="button">
              +
            </button>
            <div>iMessage</div>
            <button aria-label="Send message" type="button">
              ↑
            </button>
          </div>
          <div className="home-indicator" aria-hidden="true" />
        </div>
      </div>
    </aside>
  );
}
