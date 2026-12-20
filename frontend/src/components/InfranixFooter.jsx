import { useState } from "react";
import { ArrowUp, Headphones, Mail, MapPin, Phone, Send, Settings, Shield, Zap } from "lucide-react";

const BASE = "https://infranix-digital.vercel.app";

export default function InfranixFooter() {
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);

  const handleSubscribe = (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubscribed(true);
    setEmail("");
    setTimeout(() => setSubscribed(false), 3000);
  };

  return (
    <footer className="infranix-footer">
      <div className="infranix-footer-container">
        {/* Column 1: Brand Info & Socials */}
        <div className="infranix-footer-about">
          <div className="infranix-footer-brand-lockup">
            <img
              src="/infranix-logo.png"
              alt="Infranix Digital icon logo"
              className="infranix-footer-logo-icon"
              decoding="async"
            />
            <div className="infranix-footer-brand-title">
              <div>
                <span className="brand-main">Infranix</span>{" "}
                <span className="brand-sub">Digital</span>
              </div>
              <span className="infranix-footer-tagline">Innovate &bull; Build &bull; Grow</span>
            </div>
          </div>
          <p className="infranix-footer-bio">
            Infranix Digital is an enterprise digital engineering and technology consulting practice
            led by <strong>Ritik Kushwaha</strong>, delivering mission-critical web platforms,
            institutional ERP software, AI solutions, and automation systems.
          </p>
          <div className="infranix-social-icons">
            <a
              href="https://www.linkedin.com/in/ritik-kushwaha-bb76a0355/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Infranix Digital on LinkedIn"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
              </svg>
            </a>
            <a
              href="https://github.com/rk-creater-ctrl"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Infranix Digital on GitHub"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M12 2C6.48 2 2 6.58 2 12.23C2 16.75 4.87 20.58 8.84 21.93C9.34 22.02 9.52 21.71 9.52 21.44C9.52 21.2 9.51 20.41 9.51 19.57C7 20.04 6.35 18.95 6.15 18.38C6.04 18.09 5.55 17.2 5.12 16.96C4.77 16.77 4.27 16.3 5.11 16.29C5.9 16.28 6.46 17.03 6.65 17.34C7.55 18.89 8.99 18.45 9.56 18.18C9.65 17.52 9.91 17.07 10.2 16.81C7.98 16.56 5.66 15.69 5.66 11.82C5.66 10.72 6.05 9.81 6.68 9.1C6.58 8.85 6.23 7.82 6.78 6.43C6.78 6.43 7.62 6.16 9.53 7.47C10.33 7.24 11.18 7.13 12.03 7.13C12.88 7.13 13.73 7.24 14.53 7.47C16.44 6.15 17.28 6.43 17.28 6.43C17.83 7.82 17.48 8.85 17.38 9.1C18.01 9.81 18.4 10.71 18.4 11.82C18.4 15.7 16.07 16.56 13.85 16.81C14.22 17.13 14.54 17.75 14.54 18.71C14.54 20.09 14.53 21.19 14.53 21.44C14.53 21.71 14.71 22.03 15.21 21.93C19.13 20.58 22 16.74 22 12.23C22 6.58 17.52 2 12 2Z" />
              </svg>
            </a>
            <a
              href="https://x.com/_CodeNexus"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Infranix Digital on X"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                <path d="M22.46 6C21.69 6.35 20.86 6.58 20 6.69C20.88 6.16 21.56 5.32 21.88 4.31C21.05 4.81 20.13 5.16 19.16 5.36C18.37 4.5 17.26 4 16 4C13.65 4 11.73 5.92 11.73 8.29C11.73 8.63 11.77 8.96 11.84 9.27C8.28 9.09 5.11 7.38 3 4.79C2.63 5.42 2.42 6.16 2.42 6.94C2.42 8.43 3.17 9.75 4.33 10.5C3.62 10.5 2.96 10.3 2.38 10V10.03C2.38 12.11 3.86 13.85 5.82 14.24C5.46 14.34 5.08 14.39 4.69 14.39C4.42 14.39 4.15 14.36 3.89 14.31C4.43 16.02 6 17.26 7.89 17.29C6.43 18.45 4.58 19.13 2.56 19.13C2.22 19.13 1.88 19.11 1.54 19.07C3.44 20.29 5.7 21 8.12 21C16 21 20.33 14.46 20.33 8.79C20.33 8.6 20.33 8.42 20.32 8.23C21.16 7.63 21.88 6.87 22.46 6Z" />
              </svg>
            </a>
            <a
              href="https://www.instagram.com/_.ritik_25"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Infranix Digital on Instagram"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
            </a>
            <a
              href="https://wa.me/+916266324835"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chat with Infranix Digital on WhatsApp"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2ZM17.85 16.01C17.6 16.71 16.41 17.35 15.84 17.44C15.32 17.52 14.67 17.55 13.95 17.32C13.51 17.18 12.95 17 12.23 16.69C9.2 15.38 7.22 12.33 7.07 12.13C6.92 11.93 5.84 10.49 5.84 9C5.84 7.51 6.62 6.78 6.9 6.48C7.18 6.18 7.51 6.1 7.72 6.1C7.92 6.1 8.13 6.1 8.31 6.11C8.5 6.12 8.75 6.04 9 6.64C9.26 7.26 9.88 8.76 9.95 8.91C10.03 9.06 10.08 9.24 9.98 9.44C9.88 9.64 9.83 9.76 9.68 9.94C9.53 10.12 9.36 10.34 9.23 10.47C9.08 10.62 8.92 10.78 9.1 11.08C9.28 11.38 9.88 12.37 10.78 13.17C11.94 14.2 12.91 14.52 13.21 14.67C13.51 14.82 13.69 14.8 13.87 14.6C14.05 14.4 14.63 13.71 14.83 13.41C15.03 13.11 15.23 13.16 15.51 13.26C15.79 13.36 17.28 14.09 17.58 14.24C17.88 14.39 18.08 14.47 18.15 14.59C18.23 14.72 18.23 15.31 17.85 16.01Z" />
              </svg>
            </a>
          </div>
        </div>

        {/* Column 2: Quick Links */}
        <div className="infranix-footer-links">
          <h3>
            <Zap size={14} aria-hidden="true" /> Quick Links
          </h3>
          <ul>
            <li><a href={`${BASE}/index.html`} target="_blank" rel="noopener noreferrer">Home</a></li>
            <li><a href={`${BASE}/about.html`} target="_blank" rel="noopener noreferrer">About</a></li>
            <li><a href={`${BASE}/projects.html`} target="_blank" rel="noopener noreferrer">Projects</a></li>
            <li><a href={`${BASE}/contact.html`} target="_blank" rel="noopener noreferrer">Contact</a></li>
          </ul>
        </div>

        {/* Column 3: Services */}
        <div className="infranix-footer-links">
          <h3>
            <Settings size={14} aria-hidden="true" /> Services
          </h3>
          <ul>
            <li><a href={`${BASE}/services.html`} target="_blank" rel="noopener noreferrer">Services</a></li>
            <li><a href={`${BASE}/school-website.html`} target="_blank" rel="noopener noreferrer">School Website</a></li>
            <li><a href={`${BASE}/school-management-system.html`} target="_blank" rel="noopener noreferrer">School Management</a></li>
            <li><a href={`${BASE}/website-erp-software.html`} target="_blank" rel="noopener noreferrer">Website + ERP</a></li>
            <li><a href={`${BASE}/website-maintenance.html`} target="_blank" rel="noopener noreferrer">Maintenance</a></li>
            <li><a href={`${BASE}/pricing.html`} target="_blank" rel="noopener noreferrer">Pricing</a></li>
            <li><a href={`${BASE}/order.html`} className="cyan-link" target="_blank" rel="noopener noreferrer">Order</a></li>
          </ul>
        </div>

        {/* Column 4: Policies */}
        <div className="infranix-footer-links">
          <h3>
            <Shield size={14} aria-hidden="true" /> Policies
          </h3>
          <ul>
            <li><a href={`${BASE}/privacy-policy.html`} target="_blank" rel="noopener noreferrer">Privacy Policy</a></li>
            <li><a href={`${BASE}/terms-and-conditions.html`} target="_blank" rel="noopener noreferrer">Terms and Conditions</a></li>
            <li><a href={`${BASE}/refund-cancellation-policy.html`} target="_blank" rel="noopener noreferrer">Refund/Cancellation</a></li>
            <li><a href={`${BASE}/service-policy.html`} target="_blank" rel="noopener noreferrer">Service Policy</a></li>
            <li><a href={`${BASE}/disclaimer.html`} target="_blank" rel="noopener noreferrer">Disclaimer</a></li>
          </ul>
        </div>

        {/* Column 5: Contact & Newsletter */}
        <div className="infranix-footer-contact">
          <h3>
            <Headphones size={14} aria-hidden="true" /> Contact
          </h3>
          <div className="infranix-footer-contact-items">
            <p><MapPin size={14} aria-hidden="true" /> Rewa, Madhya Pradesh, India</p>
            <p><Phone size={14} aria-hidden="true" /> <a href="tel:+916266324835">+91 6266324835</a></p>
            <p><Mail size={14} aria-hidden="true" /> <a href="mailto:ritikkushwaha3893@gmail.com">ritikkushwaha3893@gmail.com</a></p>
          </div>

          <div className="infranix-footer-newsletter">
            <div className="newsletter-head">
              <Send size={16} aria-hidden="true" />
              <div>
                <strong>Stay Updated</strong>
                <span>Get the latest updates from Infranix Digital</span>
              </div>
            </div>
            <form className="newsletter-form" onSubmit={handleSubscribe}>
              <input
                type="email"
                placeholder="Your Email Address"
                required
                aria-label="Your Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button type="submit">{subscribed ? "Subscribed!" : "Subscribe"}</button>
            </form>
          </div>
        </div>
      </div>

      {/* Bottom Bar with Scroll-to-Top Button */}
      <div className="infranix-footer-bottom-bar">
        <div className="infranix-footer-copyright">
          &copy; 2026 <span className="cyan-brand">Infranix Digital</span>. All Rights Reserved.
        </div>

        <div className="infranix-footer-policy-source">
          <a href={`${BASE}/privacy-policy.html`} target="_blank" rel="noopener noreferrer">Privacy Policy</a>
          <span className="sep">|</span>
          <a href={`${BASE}/terms-and-conditions.html`} target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a>
          <span className="sep">|</span>
          <a href={`${BASE}/refund-cancellation-policy.html`} target="_blank" rel="noopener noreferrer">Refund/Cancellation Policy</a>
          <span className="sep">|</span>
          <a href={`${BASE}/service-policy.html`} target="_blank" rel="noopener noreferrer">Service Policy</a>
          <span className="sep">|</span>
          <a href={`${BASE}/disclaimer.html`} target="_blank" rel="noopener noreferrer">Disclaimer</a>
        </div>

        <button
          className="infranix-footer-scroll-top"
          type="button"
          aria-label="Scroll to top"
          title="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
      </div>
    </footer>
  );
}
