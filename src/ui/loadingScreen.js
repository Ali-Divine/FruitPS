const AISLE_SLIDES = [
  {
    src: './loading/aisle-1.jpg',
    title: 'AISLE 1 • FRESH PRODUCE',
    tip: 'Checking ripeness on apples, bananas & oranges...'
  },
  {
    src: './loading/aisle-2.jpg',
    title: 'PRODUCE BINS • MANGO & AVOCADO',
    tip: 'Warming up seed bikes & sweet charm waves...'
  },
  {
    src: './loading/aisle-3.jpg',
    title: 'SUPERMARKET FLOOR • ALL AISLES OPEN',
    tip: 'Exiting the fruit aisle into the supermarket arena!'
  }
];

export class LoadingScreen {
  constructor() {
    this.elScreen = document.getElementById('loading-screen');
    this.elPhotoA = document.getElementById('loading-photo-a');
    this.elPhotoB = document.getElementById('loading-photo-b');
    this.elTitle = document.getElementById('loading-aisle-title');
    this.elTip = document.getElementById('loading-tip');
    this.elFill = document.getElementById('loading-bar-fill');
    this.elFruitLabel = document.getElementById('loading-fruit-label');
    this.elPct = document.getElementById('loading-pct');
    this._timer = null;
  }

  run(fruit, onComplete) {
    this.elScreen.classList.remove('hidden');
    this.elFruitLabel.textContent = `Dropping into Fruit Aisle as ${fruit.emoji} ${fruit.name}`;
    this.elFill.style.width = '0%';
    this.elPct.textContent = '0%';

    let slideIdx = 0;
    let useA = true;
    this.elPhotoA.src = AISLE_SLIDES[0].src;
    this.elPhotoA.classList.add('active');
    this.elPhotoB.classList.remove('active');
    this.elTitle.textContent = AISLE_SLIDES[0].title;
    this.elTip.textContent = AISLE_SLIDES[0].tip;

    const totalMs = 2850;
    const stepMs = 45;
    const slideIntervalMs = 920;
    let elapsed = 0;
    let lastSlideSwitch = 0;

    clearInterval(this._timer);
    this._timer = setInterval(() => {
      elapsed += stepMs;
      const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
      this.elFill.style.width = `${pct}%`;
      this.elPct.textContent = `${pct}%`;

      if (elapsed - lastSlideSwitch >= slideIntervalMs && slideIdx < AISLE_SLIDES.length - 1) {
        lastSlideSwitch = elapsed;
        slideIdx += 1;
        const slide = AISLE_SLIDES[slideIdx];
        const incoming = useA ? this.elPhotoB : this.elPhotoA;
        const outgoing = useA ? this.elPhotoA : this.elPhotoB;
        useA = !useA;

        incoming.src = slide.src;
        incoming.classList.add('active');
        outgoing.classList.remove('active');
        this.elTitle.textContent = slide.title;
        this.elTip.textContent = slide.tip;
      }

      if (elapsed >= totalMs) {
        clearInterval(this._timer);
        this.elScreen.classList.add('hidden');
        onComplete();
      }
    }, stepMs);
  }
}
