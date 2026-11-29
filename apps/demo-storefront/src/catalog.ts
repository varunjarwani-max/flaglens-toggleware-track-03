export interface StoreProduct {
  id: string;
  sku: string;
  category: string;
  name: string;
  subtitle: string;
  price: number;
  imageUrl: string;
  imageAlt: string;
  spec: string;
  availability: string;
}

export const STORE_PRODUCTS: StoreProduct[] = [
  {
    id: 'kestrel-dac-01',
    sku: 'KA-DAC01',
    category: 'Desktop Amplification',
    name: 'Monolith D1 Balanced DAC',
    subtitle: 'CNC-milled 6061 aluminum enclosure with discrete Class-A headphone stage.',
    price: 340,
    imageUrl: '/src/assets/images/product_dac_amp_1795934680942.jpg',
    imageAlt: 'Monolith D1 brushed silver aluminum desktop DAC and headphone amplifier on architectural concrete',
    spec: '32-bit / 768kHz · 124dB SNR',
    availability: 'In Stock',
  },
  {
    id: 'kestrel-ref-02',
    sku: 'KA-REF02',
    category: 'Reference Monitoring',
    name: 'Open-Back Studio Monitor H4',
    subtitle: 'Acoustic perforated grille, zero-resonance graphite yoke, calibrated flat response.',
    price: 490,
    imageUrl: '/src/assets/images/product_studio_headphones_1795934683701.jpg',
    imageAlt: 'Open-Back Studio Monitor H4 matte graphite reference headphones on stone pedestal',
    spec: '50mm Planar · 38 Ohm',
    availability: 'In Stock',
  },
  {
    id: 'kestrel-dial-03',
    sku: 'KA-CTL03',
    category: 'Tactile Control',
    name: 'Knurled Studio Rotary Dial',
    subtitle: 'Weighted stainless-steel bearing encoder for DAW scrubbing and monitor gain.',
    price: 145,
    imageUrl: '/src/assets/images/product_rotary_controller_1795934682363.jpg',
    imageAlt: 'Knurled Studio Rotary Dial machined dark slate aluminum macro controller on clean desk',
    spec: 'USB-C / BLE 5.3 · 360 PPR',
    availability: 'Limited Run',
  },
];
