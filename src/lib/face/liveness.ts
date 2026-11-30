// Prova de vida simples: a pessoa olha para a câmera e depois vira o rosto para o lado pedido.
// Uma foto parada não completa o desafio. Não substitui um sensor de profundidade, mas
// barra a fraude mais comum (mostrar a foto de outra pessoa no celular).

export type Point = { x: number; y: number };
export type Turn = "left" | "right";

/**
 * Giro horizontal estimado pelos 68 pontos do rosto: posição da ponta do nariz (30)
 * entre os cantos externos dos olhos (36 e 45). Perto de 0 = de frente; o sinal indica o lado
 * na imagem (positivo = nariz mais perto do olho que aparece à direita da imagem).
 */
export function yaw(points: Point[]) {
  const left = points[36];
  const right = points[45];
  const nose = points[30];
  if (!left || !right || !nose) return 0;
  const width = right.x - left.x;
  if (width <= 0) return 0;
  const mid = (left.x + right.x) / 2;
  return (nose.x - mid) / width;
}

export const FRONTAL_MAX = 0.08;
export const TURN_MIN = 0.16;

/**
 * Na tela espelhada (como um espelho), "vire para a direita" da pessoa
 * aparece com o nariz indo para a esquerda da imagem da câmera.
 */
export function turnDone(value: number, turn: Turn) {
  return turn === "right" ? value <= -TURN_MIN : value >= TURN_MIN;
}

export function isFrontal(value: number) {
  return Math.abs(value) <= FRONTAL_MAX;
}

export function randomTurn(): Turn {
  return Math.random() < 0.5 ? "left" : "right";
}
