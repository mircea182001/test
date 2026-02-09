/**
 * Lando Norris Website - JavaScript
 * GSAP Animations + Lenis Smooth Scroll
 * =====================================
 */

// Register GSAP plugins
gsap.registerPlugin(ScrollTrigger);

// Global variables
let lenis;
let isLoaded = false;

// ============================================
// Initialize on DOM Ready
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    initLoader();
});

// ============================================
// Loader Animation
// ============================================
function initLoader() {
    const loader = document.getElementById('loader');
    const loaderLine = document.querySelector('.loader-line');
    const loaderLogo = document.querySelector('.loader-logo');
    const curtainLeft = document.querySelector('.loader-curtain-left');
    const curtainRight = document.querySelector('.loader-curtain-right');
    
    // Prevent scroll during load
    document.body.classList.add('no-scroll');
    
    const loaderTL = gsap.timeline({
        onComplete: () => {
            isLoaded = true;
            document.body.classList.remove('no-scroll');
            initAll();
        }
    });
    
    loaderTL
        // Line traces center
        .to(loaderLine, {
            width: '200px',
            duration: 0.8,
            ease: 'power2.inOut'
        })
        // Logo fades in
        .to(loaderLogo, {
            opacity: 1,
            y: 0,
            duration: 0.5,
            ease: 'power2.out'
        }, '-=0.2')
        // Pause
        .to({}, { duration: 0.3 })
        // Line shrinks
        .to(loaderLine, {
            width: 0,
            duration: 0.4,
            ease: 'power2.in'
        })
        // Logo fades out
        .to(loaderLogo, {
            opacity: 0,
            duration: 0.3,
            ease: 'power2.in'
        }, '-=0.3')
        // Curtains open
        .to(curtainLeft, {
            xPercent: -100,
            duration: 1,
            ease: 'power4.inOut'
        })
        .to(curtainRight, {
            xPercent: 100,
            duration: 1,
            ease: 'power4.inOut'
        }, '<')
        // Hide loader
        .to(loader, {
            autoAlpha: 0,
            duration: 0.1
        });
}

// ============================================
// Initialize All Components
// ============================================
function initAll() {
    initLenis();
    initNavigation();
    initHeroAnimations();
    initTextReveals();
    initSignatureAnimation();
    initPhotoParallax();
    initHelmetsScroll();
    initMagneticButtons();
    initCountdown();
    initNewsletterForm();
}

// ============================================
// Lenis Smooth Scroll
// ============================================
function initLenis() {
    lenis = new Lenis({
        duration: 1.2,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: 'vertical',
        gestureOrientation: 'vertical',
        smoothWheel: true,
        wheelMultiplier: 1,
        touchMultiplier: 2,
        infinite: false,
    });

    // Connect Lenis to GSAP ScrollTrigger
    lenis.on('scroll', ScrollTrigger.update);

    gsap.ticker.add((time) => {
        lenis.raf(time * 1000);
    });

    gsap.ticker.lagSmoothing(0);
}

// ============================================
// Navigation
// ============================================
function initNavigation() {
    const navbar = document.getElementById('navbar');
    const navToggle = document.getElementById('navToggle');
    const mobileMenu = document.getElementById('mobileMenu');
    const mobileLinks = document.querySelectorAll('.mobile-nav-link');
    
    // Scroll effect for navbar
    ScrollTrigger.create({
        start: 'top -80',
        end: 99999,
        toggleClass: { className: 'scrolled', targets: navbar }
    });
    
    // Mobile menu toggle
    if (navToggle && mobileMenu) {
        navToggle.addEventListener('click', () => {
            navToggle.classList.toggle('active');
            mobileMenu.classList.toggle('active');
            
            if (mobileMenu.classList.contains('active')) {
                lenis.stop();
                // Animate links
                gsap.fromTo(mobileLinks, 
                    { opacity: 0, y: 30 },
                    { 
                        opacity: 1, 
                        y: 0, 
                        duration: 0.5,
                        stagger: 0.1,
                        ease: 'power2.out',
                        delay: 0.2
                    }
                );
            } else {
                lenis.start();
            }
        });
        
        // Close on link click
        mobileLinks.forEach(link => {
            link.addEventListener('click', () => {
                navToggle.classList.remove('active');
                mobileMenu.classList.remove('active');
                lenis.start();
            });
        });
    }
}

// ============================================
// Hero Animations
// ============================================
function initHeroAnimations() {
    const heroTL = gsap.timeline({ delay: 0.5 });
    
    // Hero label
    heroTL.from('.hero-label .reveal-text', {
        y: '100%',
        duration: 1,
        ease: 'power4.out'
    });
    
    // Hero title lines
    heroTL.from('.hero-title .reveal-text', {
        y: '100%',
        duration: 1.2,
        stagger: 0.15,
        ease: 'power4.out'
    }, '-=0.6');
    
    // Next race widget
    heroTL.from('.next-race-card', {
        opacity: 0,
        y: 50,
        duration: 0.8,
        ease: 'power2.out'
    }, '-=0.4');
    
    // Scroll prompt
    heroTL.from('.scroll-prompt', {
        opacity: 0,
        y: 20,
        duration: 0.6,
        ease: 'power2.out'
    }, '-=0.2');
    
    // Blob animations
    gsap.to('.blob-1', {
        x: 50,
        y: 30,
        duration: 8,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut'
    });
    
    gsap.to('.blob-2', {
        x: -30,
        y: -40,
        duration: 10,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut'
    });
}

// ============================================
// Text Reveal Animations
// ============================================
function initTextReveals() {
    // Message section text reveals
    gsap.utils.toArray('.message-text .reveal-text').forEach((text, i) => {
        gsap.from(text, {
            scrollTrigger: {
                trigger: text,
                start: 'top 85%',
                end: 'top 60%',
                scrub: 1
            },
            y: '100%',
            opacity: 0,
            duration: 1
        });
    });
    
    // Section titles
    gsap.utils.toArray('.section-title .reveal-text').forEach(title => {
        gsap.from(title, {
            scrollTrigger: {
                trigger: title,
                start: 'top 85%'
            },
            y: '100%',
            duration: 1,
            ease: 'power4.out'
        });
    });
    
    // Split section titles
    gsap.utils.toArray('.split-title .reveal-text').forEach(title => {
        gsap.from(title, {
            scrollTrigger: {
                trigger: title,
                start: 'top 85%'
            },
            y: '100%',
            duration: 1,
            ease: 'power4.out'
        });
    });
    
    // Store titles
    gsap.utils.toArray('.store-title .reveal-text').forEach((title, i) => {
        gsap.from(title, {
            scrollTrigger: {
                trigger: '.store-section',
                start: 'top 60%'
            },
            y: '100%',
            duration: 1,
            delay: i * 0.15,
            ease: 'power4.out'
        });
    });
}

// ============================================
// Signature Animation
// ============================================
function initSignatureAnimation() {
    const signaturePath = document.querySelector('.signature-path');
    if (!signaturePath) return;
    
    const pathLength = signaturePath.getTotalLength();
    
    gsap.set(signaturePath, {
        strokeDasharray: pathLength,
        strokeDashoffset: pathLength
    });
    
    gsap.to(signaturePath, {
        scrollTrigger: {
            trigger: '.signature-container',
            start: 'top 80%',
            end: 'top 40%',
            scrub: 1
        },
        strokeDashoffset: 0,
        duration: 2,
        ease: 'power2.inOut'
    });
}

// ============================================
// Photo Parallax
// ============================================
function initPhotoParallax() {
    // Column 1 - moves slower
    gsap.to('.photo-column-1', {
        scrollTrigger: {
            trigger: '.photo-grid-section',
            start: 'top bottom',
            end: 'bottom top',
            scrub: 1
        },
        y: -80,
        ease: 'none'
    });
    
    // Column 2 - base speed (stays put)
    gsap.to('.photo-column-2', {
        scrollTrigger: {
            trigger: '.photo-grid-section',
            start: 'top bottom',
            end: 'bottom top',
            scrub: 1
        },
        y: -40,
        ease: 'none'
    });
    
    // Column 3 - moves faster
    gsap.to('.photo-column-3', {
        scrollTrigger: {
            trigger: '.photo-grid-section',
            start: 'top bottom',
            end: 'bottom top',
            scrub: 1
        },
        y: -120,
        ease: 'none'
    });
    
    // Photo items scale on hover
    document.querySelectorAll('.photo-item').forEach(item => {
        item.addEventListener('mouseenter', () => {
            gsap.to(item.querySelector('.photo-placeholder'), {
                scale: 1.05,
                duration: 0.6,
                ease: 'power2.out'
            });
        });
        
        item.addEventListener('mouseleave', () => {
            gsap.to(item.querySelector('.photo-placeholder'), {
                scale: 1,
                duration: 0.6,
                ease: 'power2.out'
            });
        });
    });
}

// ============================================
// Helmets Horizontal Scroll
// ============================================
function initHelmetsScroll() {
    const helmetsSection = document.querySelector('.helmets-section');
    const helmetsTrack = document.querySelector('.helmets-track');
    
    if (!helmetsSection || !helmetsTrack) return;
    
    const trackWidth = helmetsTrack.scrollWidth;
    const viewportWidth = window.innerWidth;
    const scrollDistance = trackWidth - viewportWidth + 100;
    
    // Horizontal scroll on pin
    gsap.to(helmetsTrack, {
        x: -scrollDistance,
        ease: 'none',
        scrollTrigger: {
            trigger: helmetsSection,
            start: 'top top',
            end: () => `+=${scrollDistance}`,
            scrub: 1,
            pin: true,
            anticipatePin: 1,
            invalidateOnRefresh: true
        }
    });
    
    // Helmet card 3D tilt effect
    document.querySelectorAll('.helmet-card').forEach(card => {
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            const centerX = rect.width / 2;
            const centerY = rect.height / 2;
            const rotateX = (y - centerY) / 10;
            const rotateY = (centerX - x) / 10;
            
            gsap.to(card, {
                rotateX: rotateX,
                rotateY: rotateY,
                duration: 0.3,
                ease: 'power2.out'
            });
        });
        
        card.addEventListener('mouseleave', () => {
            gsap.to(card, {
                rotateX: 0,
                rotateY: 0,
                duration: 0.5,
                ease: 'power2.out'
            });
        });
    });
}

// ============================================
// Magnetic Buttons
// ============================================
function initMagneticButtons() {
    const magneticElements = document.querySelectorAll('[data-magnetic]');
    
    magneticElements.forEach(elem => {
        elem.addEventListener('mousemove', (e) => {
            const rect = elem.getBoundingClientRect();
            const x = e.clientX - rect.left - rect.width / 2;
            const y = e.clientY - rect.top - rect.height / 2;
            
            gsap.to(elem, {
                x: x * 0.3,
                y: y * 0.3,
                duration: 0.3,
                ease: 'power2.out'
            });
        });
        
        elem.addEventListener('mouseleave', () => {
            gsap.to(elem, {
                x: 0,
                y: 0,
                duration: 0.5,
                ease: 'elastic.out(1, 0.5)'
            });
        });
    });
}

// ============================================
// Race Countdown
// ============================================
function initCountdown() {
    // Set a race date (e.g., Australian GP 2026)
    const raceDate = new Date('2026-03-15T05:00:00Z').getTime();
    
    function updateCountdown() {
        const now = new Date().getTime();
        const distance = raceDate - now;
        
        if (distance < 0) {
            // Race has passed, set to next hypothetical race
            return;
        }
        
        const days = Math.floor(distance / (1000 * 60 * 60 * 24));
        const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((distance % (1000 * 60)) / 1000);
        
        const daysEl = document.getElementById('days');
        const hoursEl = document.getElementById('hours');
        const minutesEl = document.getElementById('minutes');
        const secondsEl = document.getElementById('seconds');
        
        if (daysEl) daysEl.textContent = days.toString().padStart(2, '0');
        if (hoursEl) hoursEl.textContent = hours.toString().padStart(2, '0');
        if (minutesEl) minutesEl.textContent = minutes.toString().padStart(2, '0');
        if (secondsEl) secondsEl.textContent = seconds.toString().padStart(2, '0');
    }
    
    updateCountdown();
    setInterval(updateCountdown, 1000);
}

// ============================================
// Newsletter Form
// ============================================
function initNewsletterForm() {
    const form = document.getElementById('newsletterForm');
    if (!form) return;
    
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = form.querySelector('input');
        
        if (input && input.value) {
            // Animate success
            gsap.to(input, {
                scale: 1.02,
                duration: 0.1,
                yoyo: true,
                repeat: 1,
                onComplete: () => {
                    showNotification('Thanks for subscribing!', 'success');
                    input.value = '';
                }
            });
        }
    });
}

// ============================================
// Notification System
// ============================================
function showNotification(message, type = 'success') {
    const existing = document.querySelector('.notification');
    if (existing) existing.remove();
    
    const notification = document.createElement('div');
    notification.className = 'notification';
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        bottom: 30px;
        right: 30px;
        padding: 16px 24px;
        background: ${type === 'success' ? '#D2FF00' : '#FF4444'};
        color: #111112;
        font-size: 0.875rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        z-index: 9999;
        transform: translateX(120%);
    `;
    
    document.body.appendChild(notification);
    
    gsap.to(notification, {
        x: 0,
        duration: 0.5,
        ease: 'power2.out'
    });
    
    setTimeout(() => {
        gsap.to(notification, {
            x: '120%',
            duration: 0.5,
            ease: 'power2.in',
            onComplete: () => notification.remove()
        });
    }, 3000);
}

// ============================================
// Smooth Scroll to Anchors
// ============================================
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function(e) {
        const href = this.getAttribute('href');
        if (href === '#') return;
        
        const target = document.querySelector(href);
        if (target && lenis) {
            e.preventDefault();
            lenis.scrollTo(target, {
                offset: -80,
                duration: 1.5
            });
        }
    });
});

// ============================================
// Resize Handler
// ============================================
let resizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
        ScrollTrigger.refresh();
    }, 250);
});

// ============================================
// Console Branding
// ============================================
console.log(
    '%c LN4 %c LANDO NORRIS ',
    'background: #D2FF00; color: #111112; font-size: 24px; font-weight: bold; padding: 10px;',
    'background: #111112; color: #D2FF00; font-size: 24px; font-weight: bold; padding: 10px;'
);
