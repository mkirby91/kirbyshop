import { Crop, LayoutGrid, Printer, ArrowRight, ShieldCheck } from 'lucide-react';
import type { AppScreen } from '../types';

interface HomeScreenProps {
  onNavigate: (screen: AppScreen) => void;
}

export function HomeScreen({ onNavigate }: HomeScreenProps) {
  return (
    <main className="main-container">
      <div className="home-hero">
        <h1>What would you like to do?</h1>
        <p>Pick one of the three tools below. Your original photos are always kept safe.</p>
      </div>

      <section className="home-grid" aria-label="KirbyShop Tools">
        <button
          id="home-card-crop"
          type="button"
          className="home-card"
          onClick={() => onNavigate('crop')}
        >
          <div className="home-card-icon blue">
            <Crop size={30} strokeWidth={2.2} />
          </div>
          <h2>Crop a Photo</h2>
          <p>
            Trim edges, rotate sideways photos, and save a clean copy ready for eBay or forum posts.
          </p>
          <span className="home-card-cta">
            Open Crop Tool <ArrowRight size={18} />
          </span>
        </button>

        <button
          id="home-card-combine"
          type="button"
          className="home-card green-cta"
          onClick={() => onNavigate('combine')}
        >
          <div className="home-card-icon green">
            <LayoutGrid size={30} strokeWidth={2.2} />
          </div>
          <h2>Combine Photos</h2>
          <p>
            Put 2, 3, or 4 photos together side-by-side, top-and-bottom, or in a 2×2 grid. Crop or reorder any photo easily.
          </p>
          <span className="home-card-cta">
            Open Photo Combiner <ArrowRight size={18} />
          </span>
        </button>

        <button
          id="home-card-decals"
          type="button"
          className="home-card crimson-cta"
          onClick={() => onNavigate('decals')}
        >
          <div className="home-card-icon crimson">
            <Printer size={30} strokeWidth={2.2} />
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
