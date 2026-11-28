import React from "react";

const Globe: React.FC = () => {
  return (
    <>
      <style>
        {`
          @keyframes earthRotate {
            0% { background-position: 0 0; }
            100% { background-position: 400px 0; }
          }
          @keyframes earthGlowPulse {
            0%, 100% { opacity: 0.72; transform: scale(1); }
            50% { opacity: 0.96; transform: scale(1.03); }
          }
          @keyframes twinkling { 0%,100% { opacity:0.15; } 50% { opacity:1; } }
          @keyframes twinkling-slow { 0%,100% { opacity:0.15; } 50% { opacity:1; } }
          @keyframes twinkling-long { 0%,100% { opacity:0.15; } 50% { opacity:1; } }
          @keyframes twinkling-fast { 0%,100% { opacity:0.15; } 50% { opacity:1; } }
        `}
      </style>
      <div className="flex items-center justify-center h-screen">
        <div className="relative w-[250px] h-[250px] flex items-center justify-center">
          {/* Outer atmospheric corona */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-16 rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle, rgba(125, 211, 252, 0.34) 0%, rgba(56, 189, 248, 0.18) 42%, rgba(225, 29, 72, 0.08) 64%, transparent 76%)",
              animation: "earthGlowPulse 7s ease-in-out infinite",
            }}
          />

          {/* Tight orbital horizon halo */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3 rounded-full blur-md"
            style={{
              background:
                "radial-gradient(circle, rgba(195, 244, 255, 0.12) 48%, rgba(125, 211, 252, 0.55) 66%, transparent 74%)",
            }}
          />

          {/* Rotating Earth sphere */}
          <div
            className="relative w-[250px] h-[250px] rounded-full overflow-hidden shadow-[0_0_32px_rgba(125,211,252,0.48),0_0_84px_rgba(56,189,248,0.28),0_0_130px_rgba(14,165,233,0.16),-6px_0_12px_#e0f7ff_inset,15px_2px_25px_#000_inset,-26px_-2px_38px_rgba(125,211,252,0.75)_inset,250px_0_44px_rgba(0,0,0,0.4)_inset,150px_0_38px_rgba(0,0,0,0.65)_inset]"
            style={{
              backgroundColor: "#0c1424",
              backgroundImage:
                "url('https://cdn.21st.dev/assets/mirror/f2/f2fe23d0c6a8406962e4c5ef969e13dc9de3faf37d3e7258a1067173325b254f.jpg'), radial-gradient(circle at 35% 35%, #273d5e 0%, #0d1729 55%, #05080f 100%)",
              backgroundSize: "cover",
              backgroundPosition: "left",
              animation: "earthRotate 30s linear infinite",
            }}
          >
            {/* Atmospheric Fresnel limb light */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background:
                  "radial-gradient(circle at 32% 35%, rgba(224, 247, 255, 0.12) 0%, transparent 52%, rgba(125, 211, 252, 0.32) 88%, rgba(195, 244, 255, 0.55) 100%)",
              }}
            />
          </div>

          {/* Ambient Stars */}
          <div
            className="pointer-events-none absolute left-[-20px] top-[18px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling 3s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[-40px] top-[30px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling-slow 2s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[350px] top-[90px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling-long 4s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[200px] top-[290px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling 3s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[50px] top-[270px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling-fast 1.5s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[250px] top-[-50px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling-long 4s infinite" }}
          />
          <div
            className="pointer-events-none absolute left-[290px] top-[60px] w-1 h-1 bg-white rounded-full shadow-[0_0_6px_rgba(255,255,255,0.85)]"
            style={{ animation: "twinkling-slow 2s infinite" }}
          />
        </div>
      </div>
    </>
  );
};

export default Globe;
