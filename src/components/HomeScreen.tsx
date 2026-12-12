import { Images, Printer, ArrowRight, ShieldCheck } from 'lucide-react';
import type { AppScreen } from '../types';

interface HomeScreenProps {
  onNavigate: (screen: AppScreen) => void;
}

export function HomeScreen({ onNavigate }: HomeScreenProps) {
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

      <div className="home-footer-note">
        <ShieldCheck size={20} color="#1b7a4b" />
        <span>
          Everything runs privately on your computer — saving always asks where to put your new file without touching the original.
        </span>
      </div>
    </main>
  );
}
