/** Every refusal of the rules, of the room and of the library, in words for the person playing. */
const WHY: Record<string, string> = {
  'not-your-turn': 'Ainda não é a sua vez.',
  'bad-fleet': 'Os navios não podem ficar um sobre o outro.',
  'already-fired': 'Você já atirou nessa casa.',
  'no-card': 'Você não tem essa carta.',
  'card-used': 'Você já jogou uma carta nesta vez.',
  'hand-full': 'Sua mão está cheia: troque uma das cartas.',
  'bad-target': 'Essa carta não pode ir aí.',
  started: 'A partida dessa sala já começou.',
  'name-taken': 'Já tem alguém com esse nome na sala. Use outro.',
  'too-few-players': 'Falta uma pessoa para começar.',
  'no-room': 'Não achei essa sala. Confira o código.',
  'too-many-tries': 'Foram muitas tentativas. Espere um minuto e tente de novo.',
  full: 'Essa sala já está cheia.',
  removed: 'Você foi tirado da sala.',
  'old-version': 'O jogo foi atualizado. Recarregue a página.',
  elsewhere: 'Você abriu esta sala em outro lugar.',
  'no-signal': 'Sem conexão. Confira a internet e tente de novo.',
};
export const whyOf = (problem: string) => WHY[problem] ?? 'Não deu certo. Tente de novo.';
