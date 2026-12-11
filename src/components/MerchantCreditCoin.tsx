import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

interface MerchantCreditCoinProps {
  className?: string;
  celebration?: boolean;
  impactKey?: number;
}

function createCoinFaceTexture(logo: THREE.Texture) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Coin face canvas is unavailable.');

  const center = canvas.width / 2;
  const radius = 470;
  const faceGradient = context.createRadialGradient(390, 330, 40, center, center, radius);
  faceGradient.addColorStop(0, '#fff4bf');
  faceGradient.addColorStop(0.24, '#fbbf24');
  faceGradient.addColorStop(0.64, '#d97706');
  faceGradient.addColorStop(1, '#7c2d12');
  context.fillStyle = faceGradient;
  context.beginPath();
  context.arc(center, center, radius, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = '#fef3c7';
  context.lineWidth = 18;
  context.beginPath();
  context.arc(center, center, 414, 0, Math.PI * 2);
  context.stroke();

  context.save();
  context.translate(center, center);
  context.fillStyle = '#fff7d6';
  context.font = '700 48px Arial';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.letterSpacing = '10px';
  const text = 'FABSATTIRE • MERCHANT CREDIT •';
  const chars = [...text];
  const startAngle = Math.PI * 0.82;
  const angleStep = Math.PI * 1.36 / chars.length;
  chars.forEach((char, index) => {
    const angle = startAngle + index * angleStep;
    context.save();
    context.rotate(angle);
    context.translate(0, -348);
    context.rotate(Math.PI / 2);
    context.fillText(char, 0, 0);
    context.restore();
  });
  context.restore();

  context.save();
  context.beginPath();
  context.arc(center, center, 222, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = '#2b120d';
  context.fillRect(center - 222, center - 222, 444, 444);
  if (logo.image instanceof HTMLImageElement) {
    context.drawImage(logo.image, center - 188, center - 188, 376, 376);
  }
  context.restore();

  context.strokeStyle = 'rgba(255, 247, 214, .75)';
  context.lineWidth = 10;
  context.beginPath();
  context.arc(center, center, 224, 0, Math.PI * 2);
  context.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function CoinMesh({ celebration, impactKey = 0 }: { celebration: boolean; impactKey?: number }) {
  const coinRef = useRef<THREE.Group>(null);
  const impactStrength = useRef(0);
  const logoTexture = useLoader(THREE.TextureLoader, '/logo.png');
  const faceTexture = useMemo(() => createCoinFaceTexture(logoTexture), [logoTexture]);

  useEffect(() => {
    if (impactKey > 0) impactStrength.current = 1;
  }, [impactKey]);

  useFrame((state, delta) => {
    if (!coinRef.current) return;
    impactStrength.current = Math.max(0, impactStrength.current - delta * 1.8);
    coinRef.current.rotation.y += delta * (celebration ? 2.8 : 0.72);
    coinRef.current.rotation.x = THREE.MathUtils.lerp(
      coinRef.current.rotation.x,
      (celebration ? -0.16 : -0.22 + Math.sin(state.clock.elapsedTime * 0.8) * 0.04)
        + Math.sin(state.clock.elapsedTime * 38) * impactStrength.current * 0.12,
      0.08,
    );
    coinRef.current.rotation.z = THREE.MathUtils.lerp(
      coinRef.current.rotation.z,
      Math.sin(state.clock.elapsedTime * 31) * impactStrength.current * 0.09,
      0.16,
    );
    coinRef.current.position.y = Math.sin(state.clock.elapsedTime * 1.15) * (celebration ? 0.08 : 0.035);
  });

  return (
    <group ref={coinRef} rotation={[0, 0.28, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[1.38, 1.38, 0.28, 96, 2]} />
        <meshStandardMaterial attach="material-0" color="#b45309" metalness={0.92} roughness={0.22} />
        <meshStandardMaterial attach="material-1" map={faceTexture} metalness={0.72} roughness={0.23} />
        <meshStandardMaterial attach="material-2" map={faceTexture} metalness={0.72} roughness={0.23} />
      </mesh>
    </group>
  );
}

export function MerchantCreditCoin({ className = '', celebration = false, impactKey = 0 }: MerchantCreditCoinProps) {
  return (
    <div
      className={`aspect-square min-h-0 shrink-0 overflow-hidden rounded-full ${className}`}
      role="img"
      aria-label="Three-dimensional rotating Fabsattire credit coin"
    >
      <Canvas
        camera={{ position: [0, 0, 4.6], fov: 38 }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true }}
        shadows
      >
        <ambientLight intensity={1.7} />
        <directionalLight position={[3, 4, 5]} intensity={3.4} color="#fff1bd" castShadow />
        <pointLight position={[-3, -1, 4]} intensity={2.2} color="#fb923c" />
        <CoinMesh celebration={celebration} impactKey={impactKey} />
      </Canvas>
    </div>
  );
}
