// Rising dust: small flat specks that turn as they rise, so each one flashes up, thin on its side or upright; a few are bright
// and shine a little. Measured from the user's reference video (2026-12-25, 720 x 404): about 30 in a square of the short side,
// 2-4 px, most of them faint, rising some 0.15 of the short side a second.
export const DUST: Record<string, string> = {
  fxDust: `uniform float _amount, _size, _speed, _wind, _glow; uniform vec4 _color;
void main() {
  vec2 p = (uv - 0.5) * vec2(max(_Aspect, 1.0), max(1.0 / _Aspect, 1.0)); float sum = 0.0;
  for (int l = 0; l < 4; l++) {
    float n = float(l), cell = 0.2 + 0.02 * n, v = 0.15 * _speed * (0.55 + 0.3 * n);
    vec2 q = (p - vec2(_wind * v, v) * _T) / cell + n * 17.3, i = floor(q), key = mod(i, 289.0) + n * 31.0;
    float a = rnd(key), b = rnd(key + 5.7), c = rnd(key + 11.9), on = rnd(key + 19.1);
    if (on > _amount) continue;
    vec2 d = (q - i - 0.18 - 0.64 * vec2(a, b) - vec2(sin(_T * (0.6 + c) + a * TAU) * 0.05, 0.0)) * cell;
    float turning = _T * (1.6 + 3.0 * b) + c * TAU, r = 0.0021 * _size * (0.65 + 0.8 * a);
    vec2 flat2 = r * vec2(mix(0.35, 1.5, abs(cos(turning))), mix(0.35, 1.5, abs(sin(turning * 0.8 + a))));
    float bright = pow(c, 3.0) * 0.75 + 0.07, flash = 0.35 + 0.65 * abs(sin(turning * 0.7 + b * TAU));
    float far = length(d), halo = max(0.0, 1.0 - far / (0.16 * cell));
    sum += bright * flash * (exp(-dot(d / flat2, d / flat2) * 0.7) * 1.3 + _glow * bright * 0.09 * exp(-far * far / (r * r * 12.0)) * halo);
  }
  glow(src(uv), toLin(_color.rgb) * sum);
}`,
};
