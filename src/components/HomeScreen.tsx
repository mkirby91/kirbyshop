import { useState } from 'react';
import {
  Images,
  Printer,
  ArrowRight,
  ShieldCheck,
  PlayCircle,
  Download,
  X,
} from 'lucide-react';
import type { AppScreen } from '../types';

interface HomeScreenProps {
  onNavigate: (screen: AppScreen) => void;
}

export function HomeScreen({ onNavigate }: HomeScreenProps) {
  const [showGuideVideo, setShowGuideVideo] = useState(false);

  return (
    <main className="main-container">
      <div className="home-hero">
        <h1>What would you like to do?</h1>
        <p>Pick a tool below. Your original photos are always kept safe.</p>
      </div>

      <section className="home-grid" aria-label="KirbyShop Tools">
        <button
          id="home-card-photos"
          type="button"
          className="home-card"
          onClick={() => onNavigate('photos')}
        >
          <div className="home-card-icon blue">
            <Images size={32} strokeWidth={2.1} />
          </div>
          <h2>Photos (Crop &amp; Combine)</h2>
          <p>
            Crop or rotate a single photo, or add 2 to 4 photos to put them side-by-side, top-and-bottom, or in a 2×2 grid for eBay and forums.
          </p>
          <span className="home-card-cta">
            Open Photo Studio <ArrowRight size={18} />
          </span>
        </button>

        <button
          id="home-card-decals"
          type="button"
          className="home-card crimson-cta"
          onClick={() => onNavigate('decals')}
        >
          <div className="home-card-icon crimson">
            <Printer size={32} strokeWidth={2.1} />
          </div>
          <h2>Hot Wheels Decals</h2>
          <p>
            Make numbers, clean up logos, set exact inches or millimeters, repeat decals in rows, and print on 8.5×11 paper.
          </p>
          <span className="home-card-cta">
            Open Decal Studio <ArrowRight size={18} />
          </span>
        </button>
      </section>

      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 26 }}>
        <button
          id="home-watch-guide-btn"
          type="button"
          className="btn"
          onClick={() => setShowGuideVideo(true)}
        >
          <PlayCircle size={20} color="var(--accent-blue)" />
          Watch Quick Video Guide (2:42)
        </button>
      </div>

      <div className="home-footer-note" style={{ marginTop: 22 }}>
        <ShieldCheck size={20} color="#1b7a4b" />
        <span>
          Everything runs privately on your computer — saving always asks where to put your new file without touching the original.
        </span>
      </div>

      {showGuideVideo && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="KirbyShop Video Guide"
          onClick={() => setShowGuideVideo(false)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 960 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>KirbyShop Quick Video Guide</h2>
                <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                  A 2-minute walkthrough covering cropping, combining photos, decals, and printing.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowGuideVideo(false)}
                aria-label="Close Video Guide"
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ padding: 16, background: '#0e0c0b' }}>
              <video
                src="./kirbyshop_walkthrough.mp4"
                controls
                autoPlay
                playsInline
                style={{
                  width: '100%',
                  maxHeight: '68vh',
                  borderRadius: 10,
                  display: 'block',
                  background: '#000',
                }}
              />
            </div>

            <div className="modal-footer">
              <a
                href="./kirbyshop_walkthrough.mp4"
                download="KirbyShop_Video_Guide.mp4"
                className="btn btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <Download size={16} />
                Download Video (MP4)
              </a>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowGuideVideo(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
