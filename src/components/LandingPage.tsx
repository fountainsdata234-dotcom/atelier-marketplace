import React, { useEffect, useRef, useState } from 'react';
import { AtSign, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, MapPin, Smartphone } from 'lucide-react';
import { User, UserRole } from '../types';
import './LandingPage.css';

interface LandingPageProps {
  onOpenAuth: (defaultRole: UserRole) => void;
  onNavigate: (view: string) => void;
  isDarkMode: boolean;
  promotedMerchants: User[];
  onSelectSeller: (seller: User) => void;
}

type LandingSlide = { eyebrow: string; title: string; highlight: string; description: string; image: string; imagePosition: string; note: string };

const baseSlides: LandingSlide[] = [
  {
    eyebrow: 'Made for the way you dress',
    title: 'Wear something',
    highlight: 'made for you.',
    description: 'Meet skilled tailors who turn your ideas, your measurements, and your favourite fabric into a fit that feels unmistakably yours.',
    image: '/assets/landing-african-fashion-v2.webp',
    imagePosition: 'center 52%',
    note: 'A better fit begins with a conversation',
  },
  {
    eyebrow: 'A marketplace for makers',
    title: 'Your craft deserves',
    highlight: 'to be seen.',
    description: 'Build your studio’s presence, share the details behind your work, and find people who value the skill in every stitch.',
    image: '/assets/landing-golden-atelier-v2.webp',
    imagePosition: 'center 48%',
    note: 'For independent tailors and studios',
  },
  {
    eyebrow: 'The details make the design',
    title: 'Find fabric worth',
    highlight: 'creating for.',
    description: 'Explore distinctive textiles and meet trusted fabric sellers who help bring your next one-of-a-kind look to life.',
    image: '/assets/landing-atelier-studio-v2.webp',
    imagePosition: 'center 55%',
    note: 'Discover textiles from independent sellers',
  },
  {
    eyebrow: 'Made by independent hands',
    title: 'Find your next',
    highlight: 'favourite piece.',
    description: 'Explore distinctive looks and textiles from the makers who bring every detail to life.',
    image: '/assets/landing-african-couture-v2.webp',
    imagePosition: 'center',
    note: 'Discover the work of independent makers',
  },
];

const offerings = [
  {
    category: 'Find your people',
    title: 'Good craft, closer to home.',
    description: 'Discover independent tailors and fabric merchants, and find the makers bringing style to your corner of the world.',
    action: 'Explore the marketplace',
    icon: MapPin,
    onSelect: (onNavigate: (view: string) => void, onOpenAuth: (role: UserRole) => void) => onNavigate('marketplace'),
  },
  {
    category: 'Make it yours',
    title: 'A name and a space of your own.',
    description: 'Give your studio a memorable handle, show off what you do, and make it easy for the right customers to find you.',
    action: 'Create your tailor profile',
    icon: AtSign,
    onSelect: (_onNavigate: (view: string) => void, onOpenAuth: (role: UserRole) => void) => onOpenAuth('tailor'),
  },
  {
    category: 'Show the story',
    title: 'Let every stitch have a story.',
    description: 'Share your latest looks, works in progress, and favourite fabrics through visual stories made for discovery.',
    action: 'Meet the makers',
    icon: BookOpen,
    onSelect: (onNavigate: (view: string) => void, _onOpenAuth: (role: UserRole) => void) => onNavigate('artisan'),
  },
  {
    category: 'Made for real life',
    title: 'Your atelier, wherever you are.',
    description: 'Browse, connect, and keep up with your favourite makers from the device already in your hand.',
    action: 'Find your next favourite',
    icon: Smartphone,
    onSelect: (onNavigate: (view: string) => void, _onOpenAuth: (role: UserRole) => void) => onNavigate('marketplace'),
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenAuth, onNavigate, isDarkMode, promotedMerchants, onSelectSeller }) => {
  const slides = baseSlides;
  const [activeSlide, setActiveSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [offeringsVisible, setOfferingsVisible] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const offeringsRef = useRef<HTMLElement | null>(null);

  const showSlide = (index: number) => {
    setActiveSlide((index + slides.length) % slides.length);
  };

  useEffect(() => {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotionPreference = () => setPrefersReducedMotion(motionPreference.matches);
    motionPreference.addEventListener('change', updateMotionPreference);
    return () => motionPreference.removeEventListener('change', updateMotionPreference);
  }, []);

  useEffect(() => {
    if (isPressed || isHovered || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      showSlide(activeSlide + 1);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [isPressed, isHovered, prefersReducedMotion, activeSlide]);

  useEffect(() => {
    if (prefersReducedMotion) {
      setOfferingsVisible(true);
      return;
    }

    const section = offeringsRef.current;
    if (!section) return;
    if (!('IntersectionObserver' in window)) {
      setOfferingsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setOfferingsVisible(true);
      observer.disconnect();
    }, { threshold: 0.18 });
    observer.observe(section);
    return () => observer.disconnect();
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (!isPressed) return;
    const resumeSlideshow = () => setIsPressed(false);
    window.addEventListener('pointerup', resumeSlideshow);
    window.addEventListener('pointercancel', resumeSlideshow);
    return () => {
      window.removeEventListener('pointerup', resumeSlideshow);
      window.removeEventListener('pointercancel', resumeSlideshow);
    };
  }, [isPressed]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      showSlide(activeSlide + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      showSlide(activeSlide - 1);
    }
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    if (touchStart === null) return;
    const distance = touchStart - event.changedTouches[0].clientX;
    if (Math.abs(distance) > 48) showSlide(activeSlide + (distance > 0 ? 1 : -1));
    setTouchStart(null);
  };

  const slide = slides[activeSlide];
  const firstVisibleSlideIndex = Math.max(0, Math.min(activeSlide - 2, slides.length - 5));
  const visibleSlideIndexes = slides.slice(firstVisibleSlideIndex, firstVisibleSlideIndex + 5)
    .map((_, index) => firstVisibleSlideIndex + index);

  return (
    <div className={`landing-page ${isDarkMode ? 'landing-page-dark' : 'landing-page-light'}`}>
      <section
        className="landing-hero"
        aria-label="Fabsattire introduction"
        aria-roledescription="carousel"
        onKeyDown={handleKeyDown}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onPointerDown={() => setIsPressed(true)}
        onPointerUp={() => setIsPressed(false)}
        onPointerCancel={() => setIsPressed(false)}
        onTouchStart={event => setTouchStart(event.touches[0].clientX)}
        onTouchEnd={handleTouchEnd}
      >
        <div className="landing-hero-images" aria-hidden="true">
          {slides.map((item, index) => (
            <div
              className={`landing-hero-image ${index === activeSlide ? 'is-active' : ''}`}
              key={`${item.image}-${index}`}
            >
              {(index === activeSlide || index === (activeSlide + 1) % slides.length) && (
                <img
                  src={item.image}
                  alt=""
                  style={{ objectPosition: item.imagePosition }}
                  loading={index === activeSlide ? 'eager' : 'lazy'}
                  fetchPriority={index === activeSlide ? 'high' : 'low'}
                  decoding="async"
                />
              )}
            </div>
          ))}
        </div>
        <div className="landing-hero-grain" aria-hidden="true" />
        <div className="landing-hero-content" key={activeSlide}>
          <div className="landing-hero-copy">
            <p className="landing-eyebrow"><span />{slide.eyebrow}</p>
            <h1 aria-label={`${slide.title} ${slide.highlight}`}>
              <span aria-hidden="true">{slide.title}</span>
              <strong className="landing-highlight">
                {slide.highlight}
              </strong>
            </h1>
            <p className="landing-description">{slide.description}</p>
            <div className="landing-actions">
              <button type="button" className="landing-primary-action" onClick={() => onOpenAuth('fabric_seller')}>
                Join as a Merchant
                <ArrowUpRight aria-hidden="true" size={18} />
              </button>
              <button type="button" className="landing-merchant-action" onClick={() => onOpenAuth('buyer')}>
                Join to Find a Tailor or Merchant
                <ArrowUpRight aria-hidden="true" size={18} />
              </button>
            </div>
          </div>
        </div>
        <div className="landing-hero-note" aria-hidden="true">
          <span className="landing-note-rule" />
          <span>{slide.note}</span>
        </div>
        <div className="landing-hero-footer">
          <div className="landing-carousel-controls" role="group" aria-label="Carousel position">
            <span className="landing-slide-count"><strong>{String(activeSlide + 1).padStart(2, '0')}</strong><span />{String(slides.length).padStart(2, '0')}</span>
            <div className="landing-slide-dots" role="group" aria-label="Choose a featured story">
              {visibleSlideIndexes.map(index => (
                <button
                  type="button"
                  key={`${slides[index].eyebrow}-${index}`}
                  className={index === activeSlide ? 'is-active' : ''}
                  aria-label={`Show story ${index + 1}: ${slides[index].eyebrow}`}
                  aria-pressed={index === activeSlide}
                  onClick={() => showSlide(index)}
                />
              ))}
            </div>
          </div>
        </div>
        <button type="button" className="landing-control-button landing-control-prev" aria-label="Previous story" onClick={() => showSlide(activeSlide - 1)}>
          <ArrowLeft aria-hidden="true" size={17} />
        </button>
        <button type="button" className="landing-control-button landing-control-next" aria-label="Next story" onClick={() => showSlide(activeSlide + 1)}>
          <ArrowRight aria-hidden="true" size={17} />
        </button>
      </section>

      <section
        ref={offeringsRef}
        className={`landing-offerings ${offeringsVisible ? 'is-visible' : ''}`}
        aria-labelledby="landing-offerings-heading"
      >
        <div className="landing-offerings-heading">
          <p className="landing-featured-eyebrow">A little more than a marketplace</p>
          <h2 id="landing-offerings-heading">A place for the whole craft.</h2>
          <p>Find inspiration, meet your people, and make a name for the work you love.</p>
        </div>
        <div className="landing-offerings-grid">
          {offerings.map(({ category, title, description, action, icon: Icon, onSelect }, index) => (
            <article className="landing-offering-card" key={category} style={{ transitionDelay: `${index * 90}ms` }}>
              <div className="landing-offering-card-top">
                <span className="landing-offering-icon"><Icon aria-hidden="true" size={21} /></span>
                <span className="landing-offering-index">0{index + 1}</span>
              </div>
              <p className="landing-offering-category">{category}</p>
              <h3>{title}</h3>
              <p className="landing-offering-description">{description}</p>
              <button type="button" className="landing-offering-action" onClick={() => onSelect(onNavigate, onOpenAuth)}>
                {action}<ArrowRight aria-hidden="true" size={15} />
              </button>
            </article>
          ))}
        </div>
      </section>

      {promotedMerchants.length > 0 && (
        <section className="landing-featured" aria-labelledby="featured-merchants-heading">
          <div className="landing-featured-heading">
            <div>
              <p className="landing-featured-eyebrow">Good work, worth discovering</p>
              <h2 id="featured-merchants-heading">Featured merchants</h2>
            </div>
            <span>Swipe to explore <ArrowRight aria-hidden="true" size={14} /></span>
          </div>
          <div className="landing-featured-list">
            {promotedMerchants.map((merchant) => {
              const image = merchant.avatarUrl;
              return (
                <button
                  key={merchant.id}
                  type="button"
                  onClick={() => onSelectSeller(merchant)}
                  className="landing-tailor-card"
                >
                  <div className="landing-tailor-image">
                    {image ? <img src={image} alt={`${merchant.shopName || merchant.name} promotion`} loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /> : <div className="landing-tailor-placeholder" />}
                    <span>Promoted seller</span>
                  </div>
                  <div className="landing-tailor-details">
                    <h3>{merchant.shopName || merchant.name}</h3>
                    <p>{merchant.bio || 'Independent fashion merchant'}</p>
                    <span>{merchant.location?.city || merchant.location?.state || 'Independent studio'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
