### Confetti
- Two confetti moments. Both are skipped under reduced motion.
- A sent Admission form keeps its existing burst (`components/guided-form/confetti.tsx`: 70 pieces from the success mark over 2.6s, after 820ms) until it moves to v38.
- A finished staff task bursts from the finish mark once its tick has drawn (`rainConfetti`). A green ring pulses out of the mark. Then mixed shapes (strips, squares, dots, triangles, waves and curls) fly out of its centre and flutter down: 60 on a screen under 600px, 85 wider.
- Colours: orange `#ee7300` and `#ffb066`, indigo `#0900bb` and `#7b73ff`, green `#0f7a3d` and `#4cc38a`, nothing else.
