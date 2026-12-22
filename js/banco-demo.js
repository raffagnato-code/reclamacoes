// Banco de DEMONSTRAÇÃO: vive só na memória. Nada é salvo nem enviado.
import { AGORA, Aviso, criarDados } from './dados.js';
import { CONFIG_PADRAO, HORA, DIA } from './regras.js';

export function criarBancoDemo(aoGravar) {
  const docs = new Map(), ouvintes = new Set();
  let login = null, avisaLogin = () => {}, relogio = 0;
  const copia = x => structuredClone(x);
  const consulta = q => {
    let l = [...docs].filter(([p]) => p.startsWith(q.col + '/') && !p.slice(q.col.length + 1).includes('/')).map(([p, d]) => ({ ...copia(d), id: p.split('/').pop() }));
    if (q.where) { const [c, o, v] = q.where; l = l.filter(d => o === '==' ? d[c] === v : d[c] >= v); }
    if (q.order) { const [c, dir] = q.order; l.sort((a, b) => (a[c] - b[c]) * (dir === 'desc' ? -1 : 1)); }
    return q.limit ? l.slice(0, q.limit) : l;
  };
  const avisar = () => ouvintes.forEach(f => f());
  const ligar = f => { ouvintes.add(f); queueMicrotask(f); return () => ouvintes.delete(f); };
  return {
    demo: true, temIA: false, docs,
    aoMudarLogin: cb => { avisaLogin = cb; queueMicrotask(() => cb(null)); },
    entrarDemo: uid => { login = { uid, email: docs.get('usuarios/' + uid).email }; avisaLogin(login); },
    sair: async () => { login = null; avisaLogin(null); },
    criarLogin: async email => { if ([...docs].some(([p, d]) => p.startsWith('usuarios/') && d.email === email)) throw { code: 'auth/email-already-in-use' }; return 'demo-' + docs.size; },
    enviarRedefinicao: async () => {},
    ler: async p => docs.has(p) ? copia(docs.get(p)) : null,
    buscar: async q => consulta(q),
    ouvir: (q, cb) => ligar(() => cb(consulta(q))),
    ouvirDoc: (p, cb) => ligar(() => cb(docs.has(p) ? copia(docs.get(p)) : null)),
    async gravar(ops) {
      const agora = Math.max(Date.now(), relogio + 1); relogio = agora;
      for (const o of ops) {
        if (o.novo && docs.has(o.path)) throw new Aviso('Esta reclamação já está cadastrada.');
        if (o.base !== undefined && docs.get(o.path)?.ultimoEvento !== o.base) throw new Aviso('Outra pessoa acabou de atualizar esta reclamação. Confira a ficha e tente de novo.');
        if (o.versao !== undefined && docs.get(o.path)?.atualizadaEm !== o.versao) throw new Aviso('Chegou uma novidade agora mesmo. Confira de novo.');
      }
      const novo = new Map(docs);
      for (const o of ops) {
        if (o.op === 'delete') { novo.delete(o.path); continue; }
        const d = copia(o.data); for (const k in d) if (d[k] === AGORA) d[k] = agora;
        novo.set(o.path, o.op === 'update' ? { ...copia(docs.get(o.path)), ...d } : d);
      }
      aoGravar?.(ops, docs, novo, login, agora);
      docs.clear(); novo.forEach((v, k) => docs.set(k, v)); avisar();
    }
  };
}

export async function semear(banco) {
  const D = criarDados(banco), t = Date.now(), cfg = structuredClone(CONFIG_PADRAO);
  Object.assign(cfg, { lojas: ['Loja Exemplo Norte', 'Loja Exemplo Sul', 'Loja Exemplo Centro'], fornecedores: ['Fornecedor Exemplo A', 'Fornecedor Exemplo B'], produtos: ['Colchão Exemplo Casal', 'Cama box Exemplo', 'Sofá Exemplo'] });
  const d = banco.docs;
  d.set('usuarios/dir', { nome: 'Diretoria (exemplo)', email: 'diretoria@exemplo.com', perfil: 'diretoria', ativo: true });
  d.set('usuarios/ana', { nome: 'Ana (exemplo)', email: 'ana@exemplo.com', perfil: 'funcionario', ativo: true });
  d.set('usuarios/beto', { nome: 'Beto (exemplo)', email: 'beto@exemplo.com', perfil: 'funcionario', ativo: true });
  d.set('config/geral', cfg);
  const U = { ana: { uid: 'ana', nome: 'Ana (exemplo)' }, beto: { uid: 'beto', nome: 'Beto (exemplo)' } };
  D.definirUsuario(U.ana);
  const R = n => D.porNumero(n);
  const nova = (numero, h, x) => D.criarReclamacao({ numero, publicadaEm: t - h * HORA, link: 'https://www.reclameaqui.com.br/', ...x }, cfg);
  const dono = u => ({ responsavelUid: u.uid, responsavelNome: u.nome });
  await nova('900000001', 3, { consumidor: 'Cliente Exemplo 1', loja: 'Loja Exemplo Norte', produto: 'Colchão Exemplo Casal', fornecedor: 'Fornecedor Exemplo A', categoria: 'Atraso na entrega', setor: 'Entrega', prioridade: 'alta', descricao: 'Exemplo: comprei um colchão e a entrega estava marcada para a semana passada. Ninguém apareceu e estou dormindo no chão.', ...dono(U.ana) });
  await nova('900000002', 2, { consumidor: '', categoria: 'Produto com defeito', descricao: 'Exemplo: a cama box chegou com a madeira quebrada. Quero a troca do produto.' });
  await nova('900000003', 260, { consumidor: 'Cliente Exemplo 3', loja: 'Loja Exemplo Sul', produto: 'Sofá Exemplo', categoria: 'Estorno', setor: 'Financeiro', prioridade: 'critica', descricao: 'Exemplo: cancelei a compra e o estorno não apareceu na fatura. Vou procurar o Procon.', ...dono(U.beto) });
  let r = await R('900000003');
  await D.resposta(r, 'Olá! Lamentamos o transtorno. Já pedimos ao setor financeiro a verificação do cancelamento.\n\nEquipe Studio do Sono', t - 245 * HORA);
  await D.replica(await R('900000003'), 'Exemplo: continuo sem o estorno e ninguém me dá um prazo.', t - 3 * HORA, cfg);
  await nova('900000004', 50, { consumidor: 'Cliente Exemplo 4', loja: 'Loja Exemplo Centro', produto: 'Cama box Exemplo', categoria: 'Montagem', setor: 'Montagem', descricao: 'Exemplo: o montador não trouxe as peças e a cama ficou desmontada.', ...dono(U.ana) });
  await D.resposta(await R('900000004'), 'Olá! Lamentamos o ocorrido. Estamos verificando as peças com a equipe de montagem.\n\nEquipe Studio do Sono', t - 40 * HORA);
  await D.novaTarefa(await R('900000004'), 'providencia', 'Separar as peças e agendar nova montagem', t + 20 * HORA);
  await nova('900000005', 400, { consumidor: 'Cliente Exemplo 5', loja: 'Loja Exemplo Norte', produto: 'Colchão Exemplo Casal', fornecedor: 'Fornecedor Exemplo B', categoria: 'Qualidade do produto', setor: 'Assistência técnica', descricao: 'Exemplo: o colchão afundou com três meses de uso.', ...dono(U.beto) });
  await D.resposta(await R('900000005'), 'Olá! Agendamos a visita técnica conforme combinado.\n\nEquipe Studio do Sono', t - 390 * HORA);
  await D.solucao(await R('900000005'), 'Colchão trocado após o laudo técnico.');
  for (const [n, nota, res, volt, h] of [['900000006', 9, true, true, 700], ['900000007', 3, false, false, 900]]) {
    await nova(n, h, { consumidor: 'Cliente Exemplo ' + n.at(-1), loja: 'Loja Exemplo Sul', produto: 'Sofá Exemplo', categoria: n.at(-1) === '6' ? 'Garantia' : 'Atendimento da loja', setor: 'Pós-venda', descricao: 'Exemplo: reclamação antiga usada na demonstração.', ...dono(U.ana) });
    await D.resposta(await R(n), 'Olá! Registramos o seu caso e a providência tomada.\n\nEquipe Studio do Sono', t - (h - 10) * HORA);
    await D.solucao(await R(n), 'Solução registrada para a demonstração.');
    await D.avaliacao(await R(n), { nota, resolvido: res, voltaria: volt, comentario: 'Exemplo de comentário final.', motivo: res ? '' : 'Demora no retorno', data: t - (h - 200) * HORA });
    if (res) await D.encerrar(await R(n), '');
  }
  d.set('conferencias/c1', { novas: 2, interacoes: 1, avaliacoes: 0, reputacao: '', pendencias: '', em: t - 20 * HORA, autorUid: 'ana', autorNome: U.ana.nome });
}
