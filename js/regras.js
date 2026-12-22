// Regras de negócio: prazos, leitura da reclamação, proteção de dados.
// Nada aqui depende de tela nem de banco de dados.

export const HORA = 3600e3, DIA = 24 * HORA;

export const SITUACOES = {
  triagem: 'Em triagem', nova: 'Nova', andamento: 'Em andamento',
  providencias: 'Aguardando providências', avaliacao: 'Aguardando avaliação',
  avaliada: 'Avaliada', encerrada: 'Encerrada'
};
export const PRIORIDADES = { critica: 'Crítica', alta: 'Alta', normal: 'Normal', baixa: 'Baixa' };
export const TIPOS = {
  reclamacao: 'Reclamação original', resposta: 'Resposta da empresa', replica: 'Réplica do consumidor',
  treplica: 'Tréplica da empresa', contato: 'Contato interno', providencia: 'Providência',
  documento: 'Documento', compromisso: 'Compromisso assumido', tarefa: 'Conclusão registrada',
  responsavel: 'Mudança de responsável', prazo: 'Mudança de prazo', solucao: 'Solução informada pela empresa',
  pedido: 'Pedido de avaliação', moderacao: 'Pedido de moderação', avaliacao: 'Avaliação do consumidor',
  encerramento: 'Encerramento interno', reabertura: 'Reabertura', edicao: 'Dados alterados', arquivo: 'Arquivamento'
};
export const PUBLICOS = ['reclamacao', 'resposta', 'replica', 'treplica', 'avaliacao'];

export const CONFIG_PADRAO = {
  lojas: [], setores: ['Vendas', 'Entrega', 'Montagem', 'Assistência técnica', 'Financeiro', 'Pós-venda'],
  fornecedores: [], produtos: [],
  categorias: ['Atraso na entrega', 'Produto com defeito', 'Assistência técnica', 'Troca de produto', 'Cancelamento',
    'Estorno', 'Devolução de valores', 'Produto incorreto', 'Montagem', 'Qualidade do produto', 'Atendimento da loja',
    'Pós-venda', 'Divergência comercial', 'Garantia', 'Outros'],
  prazos: { resposta: 24, replica: 24, resolucao: 5, aviso: 4, ajustar: true, tolerancia: 2 },
  expediente: { dias: [1, 2, 3, 4, 5], inicio: '09:00', fim: '18:00' },
  feriados: [],
  conferencias: ['09:30', '14:00', '17:00'],
  modelos: [
    { nome: 'Primeira resposta', texto: 'Olá! Lamentamos o transtorno relatado e agradecemos por nos avisar.\n\nJá iniciamos a verificação do seu caso com o setor responsável. [Descreva aqui somente o que já foi confirmado]\n\nPara sua segurança, trataremos os dados do pedido pelos nossos canais de atendimento.\n\nEquipe Studio do Sono' },
    { nome: 'Resposta à réplica', texto: 'Olá! Lemos a sua nova mensagem e entendemos a sua insatisfação.\n\n[Responda diretamente ao ponto levantado, com fatos confirmados]\n\nSeguimos acompanhando o caso.\n\nEquipe Studio do Sono' },
    { nome: 'Solução informada', texto: 'Olá! Registramos a seguinte providência no seu caso: [descreva a solução confirmada].\n\nCaso algum ponto não corresponda ao que você recebeu, responda por aqui para que possamos verificar.\n\nQuando puder, registre a sua avaliação sincera sobre o atendimento.\n\nEquipe Studio do Sono' }
  ],
  ia: { ativa: false, modelo: 'gemini-3.8-flash' },
  sessaoMinutos: 60, ultimoBackup: 0
};

// Junta a configuração salva com a padrão, para campos novos nunca faltarem.
export function comPadrao(c) {
  const p = structuredClone(CONFIG_PADRAO);
  if (!c) return p;
  for (const k of Object.keys(p)) {
    if (c[k] === undefined) continue;
    p[k] = (p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])) ? { ...p[k], ...c[k] } : c[k];
  }
  return p;
}

// ---------- Calendário ----------
const p2 = n => String(n).padStart(2, '0');
export const isoDia = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

const cacheFer = {};
export function feriadosNacionais(ano) {
  if (cacheFer[ano]) return cacheFer[ano];
  // Páscoa (algoritmo de Meeus)
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const sexta = new Date(ano, mes - 1, dia - 2);
  return cacheFer[ano] = [isoDia(sexta),
    ...['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(x => `${ano}-${x}`)];
}
export function diaUtil(d, cfg) {
  const s = isoDia(d);
  return cfg.expediente.dias.includes(d.getDay()) && !cfg.feriados.includes(s) && !feriadosNacionais(d.getFullYear()).includes(s);
}
function comHora(d, hhmm) { const [h, m] = hhmm.split(':').map(Number); const r = new Date(d); r.setHours(h, m, 0, 0); return r; }
export function noExpediente(t, cfg) {
  const d = new Date(t);
  return diaUtil(d, cfg) && t >= +comHora(d, cfg.expediente.inicio) && t <= +comHora(d, cfg.expediente.fim);
}
export function proximaAbertura(t, cfg) {
  let d = new Date(t);
  if (diaUtil(d, cfg) && t <= +comHora(d, cfg.expediente.inicio)) return +comHora(d, cfg.expediente.inicio);
  for (let n = 0; n < 60; n++) { d.setDate(d.getDate() + 1); if (diaUtil(d, cfg)) return +comHora(d, cfg.expediente.inicio); }
  return t;
}
// Horas corridas. Se vencer com o setor fechado, vai para algumas horas depois da próxima abertura.
export function prazoHoras(inicio, horas, cfg) {
  const t = inicio + horas * HORA;
  if (!cfg.prazos.ajustar || noExpediente(t, cfg)) return t;
  return proximaAbertura(t, cfg) + cfg.prazos.tolerancia * HORA;
}
// Dias úteis contados a partir do dia seguinte; vence no fim do expediente.
export function prazoDiasUteis(inicio, dias, cfg) {
  const d = new Date(inicio);
  for (let n = 0, g = 0; n < dias && g < 400; g++) { d.setDate(d.getDate() + 1); if (diaUtil(d, cfg)) n++; }
  return +comHora(d, cfg.expediente.fim);
}

// ---------- Situação do prazo ----------
export function prazoVigente(r) {
  if (r.encerrada || r.avaliacao) return null;
  if (!r.respondidaEm) return { nome: 'Primeira resposta', em: r.prazoResposta };
  if (r.replicaPendente) return { nome: 'Resposta à réplica', em: r.prazoReplica };
  if (!r.solucaoEmpresaEm) return { nome: 'Resolução', em: r.prazoResolucao };
  return null;
}
export function semaforo(r, cfg, agora) {
  if (r.encerrada) return 'cinza';
  const p = prazoVigente(r);
  // O prazo de resolução também conta enquanto se espera responder.
  const venc = [p?.em, (!r.solucaoEmpresaEm && !r.avaliacao) ? r.prazoResolucao : null].filter(Boolean);
  const menor = venc.length ? Math.min(...venc) : Infinity;
  if (menor < agora) return 'vermelho';
  if (menor - agora <= cfg.prazos.aviso * HORA) return 'amarelo';
  if (r.situacao === 'providencias') return 'azul';
  return 'verde';
}
export const NOMES_SEMAFORO = { verde: 'No prazo', amarelo: 'Vence em breve', vermelho: 'Atrasada', azul: 'Aguardando providências', cinza: 'Encerrada' };

export const negativa = r => !!r.avaliacao && (r.avaliacao.nota < 7 || r.avaliacao.resolvido === false);

export const FILTROS = {
  novas: ['Novas reclamações', r => !r.encerrada && ['nova', 'triagem'].includes(r.situacao)],
  semResposta: ['Sem resposta', r => !r.encerrada && !r.respondidaEm],
  replicas: ['Réplicas pendentes', r => !r.encerrada && r.replicaPendente],
  andamento: ['Em andamento', r => r.situacao === 'andamento'],
  providencias: ['Aguardando providências', r => r.situacao === 'providencias'],
  proximas: ['Próximas do vencimento', (r, c, a) => semaforo(r, c, a) === 'amarelo'],
  atrasadas: ['Atrasadas', (r, c, a) => semaforo(r, c, a) === 'vermelho'],
  resolvidas: ['Resolvidas pelo consumidor', r => r.avaliacao?.resolvido === true],
  aguardaAvaliacao: ['Aguardando avaliação', r => !r.encerrada && r.situacao === 'avaliacao'],
  negativas: ['Avaliações negativas', r => negativa(r)]
};

export function podePedirAvaliacao(r, agora) {
  if (r.encerrada || r.avaliacao) return { ok: false, motivo: 'A reclamação já foi avaliada ou encerrada.' };
  if (!r.solucaoEmpresaEm) return { ok: false, motivo: 'Registre primeiro a solução. O pedido só deve ser feito depois que o problema foi resolvido.' };
  const u = Math.max(0, ...(r.pedidos || []));
  if (u && agora - u < 15 * DIA) return { ok: false, motivo: `Aguarde 15 dias entre pedidos. Próximo a partir de ${dataHora(u + 15 * DIA)}.` };
  return { ok: true };
}

// ---------- Conferência do Reclame Aqui ----------
export function conferenciaAtrasada(ultima, cfg, agora) {
  const hoje = new Date(agora);
  if (!diaUtil(hoje, cfg)) return null;
  const passadas = cfg.conferencias.map(h => +comHora(hoje, h)).filter(t => t + 15 * 60e3 <= agora).sort((a, b) => a - b);
  const devida = passadas.at(-1);
  // Uma conferência feita até 30 minutos antes do horário também vale.
  return devida && (!ultima || ultima < devida - 30 * 60e3) ? devida : null;
}

// ---------- Caixa de entrada (leitura automática) ----------
const chaveTexto = s => semAcento(String(s || '')).replace(/[^a-z0-9]+/g, '');
// O que veio do Reclame Aqui e ainda não está no histórico da ficha.
export function novidades(en, r, eventos) {
  const ja = new Map();
  for (const e of eventos || []) if (['resposta', 'treplica', 'replica'].includes(e.tipo)) { const k = (e.tipo === 'replica' ? 'r' : 'e') + chaveTexto(e.texto); ja.set(k, (ja.get(k) || 0) + 1); }
  const inter = (en.interacoes || []).filter(i => { const k = (i.tipo === 'replica' ? 'r' : 'e') + chaveTexto(i.texto), n = ja.get(k) || 0; if (n) ja.set(k, n - 1); return !n; }).sort((a, b) => a.quando - b.quando);
  return { interacoes: inter, avaliacao: en.avaliacao && !r.avaliacao ? en.avaliacao : null };
}
export function daEntrada(en, cfg) {
  const l = lerReclamacao(en.texto, cfg), corpo = [en.titulo, en.texto].filter(Boolean).join('\n');
  const cats = [...cfg.categorias.filter(c => semAcento(c) === semAcento(en.motivo || '')), ...sugerirCategorias(corpo, cfg.categorias)];
  return { ...l, numero: en.numero, publicadaEm: en.publicadaEm, consumidor: en.consumidor, descricao: corpo, categoria: cats[0] || '', categoria2: cats.find(c => c !== cats[0]) || '', prioridade: sugerirPrioridade(corpo), temInteracoes: false, daEntrada: true };
}
export const leituraParada = (st, agora) => !!st?.ativa && (!!st.erro || (st.ultimaOk || 0) < agora - 2 * HORA);

export function alertas(recs, cfg, ultimaConf, agora, entrada = [], leitura = null) {
  const ab = recs.filter(r => !r.encerrada && !r.arquivada), g = [];
  const add = (id, titulo, lista, nivel) => lista.length && g.push({ id, titulo, lista, nivel });
  const c = conferenciaAtrasada(ultimaConf, cfg, agora);
  if (c) g.push({ id: 'conf', titulo: `Conferência das ${hora(c)} não registrada`, lista: [], nivel: 3 });
  if (leituraParada(leitura, agora)) g.push({ id: 'leitura', titulo: 'A leitura automática do Reclame Aqui parou', lista: [], nivel: 3 });
  if (entrada.length) g.push({ id: 'entrada', titulo: `Chegou do Reclame Aqui (${entrada.length})`, lista: [], qtd: entrada.length, nivel: 3 });
  const tar = tipo => ab.filter(r => (r.tarefas || []).some(t => t.tipo === tipo && !t.feitaEm && (tipo === 'providencia' || t.prazo < agora)));
  add('atrasadas', 'Prazo vencido', ab.filter(r => semaforo(r, cfg, agora) === 'vermelho'), 3);
  add('criticas', 'Casos críticos em aberto', ab.filter(r => r.prioridade === 'critica' && !r.avaliacao), 3);
  add('compromissos', 'Compromisso não cumprido', tar('compromisso'), 3);
  add('replicas', 'Réplica sem resposta', ab.filter(r => r.replicaPendente), 2);
  add('proximas', 'Vence em breve', ab.filter(r => semaforo(r, cfg, agora) === 'amarelo'), 2);
  add('semResp', 'Sem primeira resposta', ab.filter(r => !r.respondidaEm), 2);
  add('semDono', 'Sem responsável', ab.filter(r => !r.responsavelUid), 2);
  add('negativas', 'Avaliação negativa', ab.filter(negativa), 2);
  add('paradas', 'Caso crítico ou de prioridade alta sem registro há mais de um dia', ab.filter(r => ['critica', 'alta'].includes(r.prioridade) && !r.avaliacao && r.ultimaMov < agora - DIA), 2);
  add('providencias', 'Providência pendente', tar('providencia'), 1);
  add('pedidos', 'Já pode pedir avaliação', ab.filter(r => podePedirAvaliacao(r, agora).ok), 1);
  return g;
}

// ---------- Leitura do texto colado ----------
const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contem = (texto, nome) => new RegExp(`(^|[^a-z0-9])${escRe(semAcento(nome))}($|[^a-z0-9])`).test(texto);

const PALAVRAS = {
  'Atraso na entrega': ['atras', 'nao entreg', 'nao receb', 'nao chegou', 'prazo de entrega', 'sem entrega'],
  'Produto com defeito': ['defeito', 'quebrad', 'rasgad', 'danificad', 'estragad'],
  'Assistência técnica': ['assistencia', 'tecnico', 'visita tecnica', 'laudo'],
  'Troca de produto': ['trocar', 'a troca', 'troca do'], 'Cancelamento': ['cancelar', 'cancelamento', 'cancelei'],
  'Estorno': ['estorno', 'estornar', 'fatura'], 'Devolução de valores': ['reembolso', 'dinheiro de volta', 'devolucao do valor', 'devolver o dinheiro'],
  'Produto incorreto': ['produto errado', 'modelo errado', 'cor errada', 'tamanho errado', 'veio errado'],
  'Montagem': ['montagem', 'montador', 'montar'], 'Qualidade do produto': ['afund', 'deform', 'qualidade', 'mola'],
  'Atendimento da loja': ['mal atendid', 'atendimento', 'vendedor', 'grosseir'], 'Garantia': ['garantia'],
  'Divergência comercial': ['propaganda enganosa', 'cobrado a mais', 'preco diferente', 'valor diferente']
};
export function sugerirCategorias(texto, categorias) {
  const t = semAcento(texto);
  return categorias.map(c => [c, (PALAVRAS[c] || []).reduce((n, p) => n + t.split(p).length - 1, 0)])
    .filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
export function sugerirPrioridade(texto) {
  const t = semAcento(texto);
  if (/procon|processo judicial|acao judicial|justica|advogad|juizado|acidente|machuc|ferid/.test(t)) return 'critica';
  if (/idos[oa]|gestante|gravida|doente|cirurgia|hospital|dormindo no chao|recem.nascid|meses sem/.test(t)) return 'alta';
  return 'normal';
}
export function lerReclamacao(bruto, cfg) {
  const t = (bruto || '').replace(/\r/g, '').replace(/\u00a0/g, ' ').trim(), r = {}, s = semAcento(t);
  const link = t.match(/https?:\/\/(?:www\.)?reclameaqui\.com\.br\/[^\s)"'<>]+/i); if (link) r.link = link[0];
  const id = t.match(/\bID\s*[:#]?\s*(\d{5,12})\b/i); if (id) r.numero = id[1];
  const dt = t.match(/\b(\d{2})\/(\d{2})\/(\d{4})\s*(?:às|as|-|,)?\s*(\d{2}):(\d{2})/i);
  if (dt) { const d = new Date(+dt[3], +dt[2] - 1, +dt[1], +dt[4], +dt[5]); if (d.getDate() === +dt[1] && d.getMonth() === +dt[2] - 1) r.publicadaEm = +d; }
  const ped = t.match(/\b(?:pedido|nota fiscal|n\.?f\.?|contrato)\s*(?:de compra\s*)?(?:n[º°o.]*|número|numero)?\s*[:#]?\s*(?:é\s*)?([A-Z]{0,4}-?\d{3,}[\d-]*)/i);
  if (ped) r.pedido = ped[1];
  for (const [campo, lista] of [['loja', cfg.lojas], ['fornecedor', cfg.fornecedores], ['produto', cfg.produtos]]) {
    const achados = lista.filter(n => contem(s, n));
    if (achados.length === 1) r[campo] = achados[0]; // mais de um: fica para a pessoa confirmar
  }
  // Corpo: depois da linha do ID, até o começo das respostas
  let corpo = t;
  if (id) { const f = t.slice(t.indexOf(id[0]) + id[0].length).trim(); if (f.length > 40) corpo = f; }
  const temResposta = corpo.search(/\n\s*(resposta da empresa|réplica do consumidor|consideração final)/i);
  if (temResposta > 0) { r.temInteracoes = true; corpo = corpo.slice(0, temResposta); }
  corpo = corpo.replace(/\n\s*(Compartilhe|Essa reclamação foi publicada há mais de.*|Reclamar dessa empresa)\s*(?=\n|$)/gi, '').trim();
  r.descricao = corpo;
  const cats = sugerirCategorias(corpo, cfg.categorias);
  if (cats[0]) r.categoria = cats[0]; if (cats[1]) r.categoria2 = cats[1];
  r.prioridade = sugerirPrioridade(corpo);
  return r;
}

// ---------- Proteção de dados pessoais ----------
const NOME = "[A-ZÀ-Ý][a-zà-ÿ']+(?:\\s+(?:d[aeo]s?\\s+)?[A-ZÀ-Ý][a-zà-ÿ']+){0,4}";
export const PADROES = [
  ['e-mail', /[\w.+-]+@[\w-]+\.[\w.]+/g, '[E-MAIL]'],
  ['CNPJ', /\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g, '[CNPJ]'],
  ['CPF', /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[DOCUMENTO]'],
  ['cartão', /\b(?:\d{4}[ .-]?){3}\d{4}\b/g, '[CARTÃO]'],
  ['telefone', /(?:\+?55\s?)?\(?\b\d{2}\)?[\s.-]?9?\s?\d{4}[\s.-]?\d{4}\b/g, '[TELEFONE]'],
  ['telefone', /\b9?\d{4}-\d{4}\b/g, '[TELEFONE]'],
  ['CEP', /\b\d{5}-\d{3}\b/g, '[CEP]'],
  ['endereço', /\b(?:rua|r\.|avenida|av\.?|travessa|estrada|rodovia|alameda|praça)\s+[A-ZÀ-Ý][^\n,.;]*(?:,?\s*(?:n[º°o.]*\s*)?\d+)?(?:,?\s*(?:apto?\.?|apartamento|bloco|casa)\s*\w+)*/gi, '[ENDEREÇO]']
];
export function mascarar(texto, dados = {}) {
  let t = texto || '';
  const troca = (v, m) => { if (v && v.length > 2) t = t.replace(new RegExp(escRe(v), 'gi'), m); };
  troca(dados.pedido, '[PEDIDO]');
  t = t.replace(/https?:\/\/\S+/g, '[LINK]');
  for (const [, re, m] of PADROES) t = t.replace(re, m);
  troca(dados.consumidor, '[CLIENTE]');
  for (const n of (dados.consumidor || '').split(/\s+/)) if (n.length > 2 && !/^(das|dos)$/i.test(n)) t = t.replace(new RegExp(`(?<![\\p{L}])${escRe(n)}(?![\\p{L}])`, 'giu'), '[CLIENTE]');
  t = t.replace(new RegExp(`((?:[Mm]eu nome é|[Mm]e chamo|[Cc]hamo-me|[Aa]ss(?:inado|\\.)?:?|[Aa]tenciosamente,?)\\s+)${NOME}`, 'g'), '$1[CLIENTE]');
  t = t.replace(new RegExp(`((?:[Vv]endedora?|[Gg]erente|[Aa]tendente|[Mm]ontador|[Tt]écnic[oa]|[Ss]r\\.?ª?|[Ss]ra\\.?|[Ss]enhora?|[Mm]arido|[Ee]sposa|[Ff]ilh[oa]|[Mm]ãe|[Pp]ai|[Ff]uncionári[oa])\\s+(?:(?:chamad[oa]|de nome)\\s+)?)${NOME}`, 'g'), '$1[PESSOA]');
  t = t.replace(/\b\d{5,}\b/g, '[NÚMERO]');
  return t.replace(/(\[CLIENTE\])(?:\s+(?:d[aeo]s?\s+)?\[CLIENTE\])+/g, '$1');
}
// Conferência da resposta antes de copiar.
export function conferirResposta(texto, dados = {}) {
  const graves = [], avisos = [], t = texto || '', s = semAcento(t);
  if (!t.trim()) graves.push('A resposta está vazia.');
  if (/\[[^\]]+\]/.test(t)) graves.push('Há trechos entre colchetes para completar ou apagar.');
  const vistos = new Set();
  for (const [nome, re] of PADROES) if (!vistos.has(nome) && t.match(re)) { vistos.add(nome); graves.push(`Contém ${nome}, que não deve aparecer em resposta pública.`); }
  if (dados.pedido && t.includes(dados.pedido)) graves.push('Contém o número do pedido.');
  if ((dados.consumidor || '').trim().includes(' ') && s.includes(semAcento(dados.consumidor.trim()))) graves.push('Contém o nome completo do consumidor.');
  if (/reembols|estorn|devolver(emos)?|indeniz|desconto|ressarc|credito|isen(cao|tar)/.test(s)) avisos.push('Cita dinheiro (reembolso, estorno, desconto). Confirme que a diretoria autorizou.');
  if (/garantimos|com certeza|prometemos|sem falta/.test(s)) avisos.push('Faz promessa. Confirme que ela pode ser cumprida.');
  if (/foi resolvid|esta resolvid|ja resolvemos|problema solucionad|caso solucionad/.test(s) && !dados.solucaoEmpresaEm) avisos.push('Diz que o caso foi resolvido, mas não há solução registrada na ficha.');
  if (/(nota|avaliacao) (10|dez|maxima|positiva|boa)|avalie.{0,20}(positiv|bem)/.test(s)) graves.push('Pede avaliação positiva. Peça somente avaliação sincera.');
  return { graves, avisos };
}

// ---------- Datas para exibir ----------
export const dataHora = t => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '—';
export const hora = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export function distancia(t, agora) {
  const d = Math.abs(t - agora), n = d < HORA ? `${Math.max(1, Math.round(d / 60e3))} min` : d < 2 * DIA ? `${Math.round(d / HORA)} h` : `${Math.round(d / DIA)} dias`;
  return t < agora ? `venceu há ${n}` : `vence em ${n}`;
}
