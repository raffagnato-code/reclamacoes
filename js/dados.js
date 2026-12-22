// Operações do aplicativo. Tudo passa por "banco", que pode ser o Firebase
// ou a demonstração. Toda mudança em reclamação grava um evento no histórico.
import { prazoHoras, prazoDiasUteis, comPadrao, podePedirAvaliacao, DIA, dataHora, TIPOS } from './regras.js';

export const AGORA = '__agora__';
export const novoId = () => { const b = crypto.getRandomValues(new Uint8Array(10)); return [...b].map(x => x.toString(36).padStart(2, '0')).join(''); };
export class Aviso extends Error {}

export function criarDados(banco) {
  let eu = null;
  const evento = (tipo, texto, extra) => ({ tipo, texto: String(texto || '').slice(0, 20000), quando: Date.now(), em: AGORA, autorUid: eu.uid, autorNome: eu.nome, ...extra });

  async function registrar(r, tipo, texto, mud = {}, extra = {}) {
    const id = novoId();
    await banco.gravar([
      { op: 'update', path: `reclamacoes/${r.numero}`, data: { ...mud, ultimoEvento: id, ultimaMov: Date.now() }, base: r.ultimoEvento },
      { op: 'set', path: `reclamacoes/${r.numero}/eventos/${id}`, data: evento(tipo, texto, extra) }
    ]);
  }
  const auditar = (acao, detalhe) => ({ op: 'set', path: `auditoria/${novoId()}`, data: { acao, detalhe: String(detalhe || '').slice(0, 2000), em: AGORA, autorUid: eu.uid, autorNome: eu.nome } });

  return {
    banco, definirUsuario: u => { eu = u; },

    async criarReclamacao(f, cfg) {
      if (!/^\d{5,12}$/.test(f.numero || '')) throw new Aviso('Informe o número (ID) da reclamação, só com números.');
      if (!f.publicadaEm) throw new Aviso('Informe a data e a hora da publicação.');
      if (f.publicadaEm > Date.now() + 5 * 60e3) throw new Aviso('A data da publicação está no futuro.');
      if (!f.descricao?.trim()) throw new Aviso('Cole ou escreva a descrição da reclamação.');
      const id = novoId(), t = Date.now();
      const r = {
        numero: f.numero, link: f.link || '', publicadaEm: f.publicadaEm, consumidor: f.consumidor || '', pedido: f.pedido || '',
        loja: f.loja || '', produto: f.produto || '', fornecedor: f.fornecedor || '', categoria: f.categoria || '', categoria2: f.categoria2 || '',
        setor: f.setor || '', prioridade: f.prioridade || 'normal', descricao: f.descricao.trim(), obs: f.obs || '',
        responsavelUid: f.responsavelUid || '', responsavelNome: f.responsavelNome || '',
        prazoResposta: prazoHoras(f.publicadaEm, cfg.prazos.resposta, cfg), prazoResolucao: prazoDiasUteis(f.publicadaEm, cfg.prazos.resolucao, cfg), prazoReplica: 0,
        situacao: f.loja ? 'nova' : 'triagem', respondidaEm: 0, replicaPendente: false, teveReplica: false, solucaoEmpresaEm: 0,
        tarefas: [], pedidos: [], avaliacao: null, encerrada: false, encerradaEm: 0, arquivada: false,
        criadaPor: eu.uid, criadaEm: t, ultimaMov: t, ultimoEvento: id
      };
      await banco.gravar([
        { op: 'set', path: `reclamacoes/${r.numero}`, data: r, novo: true },
        { op: 'set', path: `reclamacoes/${r.numero}/eventos/${id}`, data: { ...evento('reclamacao', r.descricao), quando: r.publicadaEm } }
      ]);
      return r;
    },

    async resposta(r, texto, quando) {
      if (!texto?.trim()) throw new Aviso('Cole o texto que foi publicado.');
      await registrar(r, r.teveReplica ? 'treplica' : 'resposta', texto, {
        respondidaEm: r.respondidaEm || quando, replicaPendente: false, prazoReplica: 0,
        ...(r.situacao === 'nova' ? { situacao: 'andamento' } : {})
      }, { quando });
    },
    async replica(r, texto, quando, cfg) {
      if (!texto?.trim()) throw new Aviso('Cole o texto da réplica.');
      await registrar(r, 'replica', texto, {
        replicaPendente: true, teveReplica: true,
        // Réplica nova não reinicia um prazo que já estava correndo.
        prazoReplica: r.replicaPendente ? r.prazoReplica : prazoHoras(quando, cfg.prazos.replica, cfg),
        ...(r.situacao === 'avaliacao' ? { situacao: 'andamento', solucaoEmpresaEm: 0 } : {})
      }, { quando });
    },
    async nota(r, tipo, texto) {
      if (!texto?.trim()) throw new Aviso('Escreva o registro.');
      await registrar(r, tipo, texto);
    },
    async documento(r, nome, link) {
      if (!nome?.trim()) throw new Aviso('Dê um nome ao documento.');
      if (!/^https:\/\/\S+$/.test(link || '')) throw new Aviso('Cole o link completo, começando com https://');
      await registrar(r, 'documento', nome, {}, { link });
    },
    async novaTarefa(r, tipo, texto, prazo) {
      if (!texto?.trim()) throw new Aviso('Descreva o que precisa ser feito.');
      if (!prazo) throw new Aviso('Informe o prazo.');
      const t = { id: novoId(), tipo, texto: texto.trim(), prazo, feitaEm: 0 };
      await registrar(r, tipo, `${t.texto}\nPrazo: ${dataHora(prazo)}`, {
        tarefas: [...r.tarefas, t], ...(tipo === 'providencia' && ['nova', 'andamento'].includes(r.situacao) ? { situacao: 'providencias' } : {})
      });
    },
    async concluirTarefa(r, id) {
      const tarefas = r.tarefas.map(t => t.id === id ? { ...t, feitaEm: Date.now() } : t), t = tarefas.find(x => x.id === id);
      const resta = tarefas.some(x => x.tipo === 'providencia' && !x.feitaEm);
      await registrar(r, 'tarefa', `Concluído: ${t.texto}`, { tarefas, ...(r.situacao === 'providencias' && !resta ? { situacao: 'andamento' } : {}) });
    },
    async solucao(r, texto) {
      if (!texto?.trim()) throw new Aviso('Descreva a solução que foi confirmada.');
      if (!r.respondidaEm || r.replicaPendente) throw new Aviso('Registre antes a resposta publicada no Reclame Aqui.');
      await registrar(r, 'solucao', texto, { solucaoEmpresaEm: Date.now(), situacao: 'avaliacao' });
    },
    async pedirAvaliacao(r) {
      const p = podePedirAvaliacao(r, Date.now());
      if (!p.ok) throw new Aviso(p.motivo);
      await registrar(r, 'pedido', 'Avaliação solicitada no Reclame Aqui.', { pedidos: [...r.pedidos, Date.now()] });
    },
    async avaliacao(r, a) {
      if (!(a.nota >= 0 && a.nota <= 10)) throw new Aviso('A nota vai de 0 a 10.');
      if (a.resolvido === null || a.voltaria === null) throw new Aviso('Marque se foi resolvido e se voltaria a fazer negócio.');
      const neg = a.nota < 7 || !a.resolvido;
      if (neg && !a.motivo?.trim()) throw new Aviso('Avaliação negativa: descreva o motivo.');
      await registrar(r, 'avaliacao', `Nota ${a.nota} · Problema resolvido: ${a.resolvido ? 'sim' : 'não'} · Voltaria a fazer negócio: ${a.voltaria ? 'sim' : 'não'}${a.comentario ? '\n' + a.comentario : ''}`,
        { avaliacao: { ...a, motivo: a.motivo || '' }, situacao: 'avaliada', replicaPendente: false, prazoReplica: 0 }, { quando: a.data });
    },
    async encerrar(r, motivo) {
      if (!r.avaliacao && !motivo?.trim()) throw new Aviso('Sem avaliação do consumidor, explique por que está encerrando.');
      await registrar(r, 'encerramento', r.avaliacao ? (motivo || 'Encerrada após a avaliação do consumidor.') : `Encerrada internamente, sem avaliação. ${motivo}`,
        { encerrada: true, encerradaEm: Date.now(), situacao: 'encerrada' });
    },
    async reabrir(r, motivo) {
      if (!motivo?.trim()) throw new Aviso('Explique o motivo da reabertura.');
      await registrar(r, 'reabertura', motivo, { encerrada: false, encerradaEm: 0, situacao: r.avaliacao ? 'avaliada' : r.solucaoEmpresaEm ? 'avaliacao' : r.loja ? 'andamento' : 'triagem' });
    },
    async responsavel(r, u, motivo) {
      if (r.responsavelUid && !motivo?.trim()) throw new Aviso('Explique o motivo da redistribuição.');
      await registrar(r, 'responsavel', `${r.responsavelNome || 'Sem responsável'} → ${u.nome}${motivo ? '\n' + motivo : ''}`, { responsavelUid: u.uid, responsavelNome: u.nome });
    },
    async mudarPrazo(r, campo, valor, motivo) {
      if (!valor) throw new Aviso('Informe a nova data.');
      if (!motivo?.trim()) throw new Aviso('A justificativa é obrigatória.');
      const nome = { prazoResposta: 'Primeira resposta', prazoResolucao: 'Resolução' }[campo];
      await registrar(r, 'prazo', `${nome}: ${dataHora(r[campo])} → ${dataHora(valor)}\nJustificativa: ${motivo}`, { [campo]: valor });
    },
    async editar(r, f) {
      const nomes = { link: 'Link', consumidor: 'Consumidor', pedido: 'Pedido', loja: 'Loja', produto: 'Produto', fornecedor: 'Fornecedor', categoria: 'Motivo principal', categoria2: 'Motivo secundário', setor: 'Setor', prioridade: 'Prioridade', obs: 'Observações internas' };
      const mud = {}, txt = [];
      for (const k in nomes) if (f[k] !== undefined && f[k] !== r[k]) { mud[k] = f[k]; txt.push(`${nomes[k]}: ${r[k] || 'vazio'} → ${f[k] || 'vazio'}`); }
      if (!txt.length) throw new Aviso('Nada foi alterado.');
      if (r.situacao === 'triagem' && mud.loja) mud.situacao = r.respondidaEm ? 'andamento' : 'nova';
      await registrar(r, 'edicao', txt.join('\n'), mud);
    },
    async arquivar(r, motivo) {
      if (!motivo?.trim()) throw new Aviso('Explique o motivo.');
      await registrar(r, 'arquivo', `Retirada das listas. ${motivo}`, { arquivada: true, encerrada: true, encerradaEm: Date.now(), situacao: 'encerrada' });
    },

    async conferencia(f) {
      await banco.gravar([{ op: 'set', path: `conferencias/${novoId()}`, data: { novas: f.novas, interacoes: f.interacoes, avaliacoes: f.avaliacoes, reputacao: f.reputacao || '', pendencias: f.pendencias || '', em: AGORA, autorUid: eu.uid, autorNome: eu.nome } }]);
    },
    async salvarConfig(cfg, oque) {
      await banco.gravar([{ op: 'set', path: 'config/geral', data: comPadrao(cfg) }, auditar('Configuração alterada', oque)]);
    },
    async salvarUsuario(u, novo) {
      if (!u.nome?.trim()) throw new Aviso('Informe o nome.');
      let uid = u.uid;
      if (novo) uid = await banco.criarLogin(u.email.trim().toLowerCase());
      const data = { nome: u.nome.trim(), email: u.email.trim().toLowerCase(), perfil: u.perfil, ativo: u.ativo };
      await banco.gravar([{ op: 'set', path: `usuarios/${uid}`, data }, auditar(novo ? 'Usuário criado' : 'Usuário alterado', `${data.nome} · ${data.perfil} · ${data.ativo ? 'ativo' : 'desativado'}`)]);
      if (novo) await banco.enviarRedefinicao(data.email);
    },

    // Caixa de entrada: preenchida pela leitura automática, quando contratada.
    ouvirIntegracao: (cb, er) => banco.ouvirDoc('integracao/status', cb, er),
    ouvirEntrada: (cb, er) => banco.ouvir({ col: 'entrada' }, cb, er),
    tirarDaEntrada: en => banco.gravar([{ op: 'delete', path: `entrada/${en.numero}`, versao: en.atualizadaEm }]),
    async registrarInteracao(r, i, cfg) {
      if (i.tipo === 'replica') return this.replica(r, i.texto, i.quando, cfg);
      return this.resposta(r, i.texto, i.quando);
    },

    ouvirAbertas: (cb, er) => banco.ouvir({ col: 'reclamacoes', where: ['encerrada', '==', false] }, cb, er),
    fechadas: () => banco.buscar({ col: 'reclamacoes', where: ['encerradaEm', '>=', Date.now() - 180 * DIA], order: ['encerradaEm', 'desc'], limit: 300 }),
    porNumero: n => banco.ler(`reclamacoes/${n}`),
    ouvirEventos: (n, cb, er) => banco.ouvir({ col: `reclamacoes/${n}/eventos`, order: ['em', 'asc'] }, cb, er),
    ouvirConferencias: (cb, er) => banco.ouvir({ col: 'conferencias', order: ['em', 'desc'], limit: 20 }, cb, er),
    ouvirConfig: (cb, er) => banco.ouvirDoc('config/geral', d => cb(comPadrao(d)), er),
    ouvirUsuarios: (cb, er) => banco.ouvir({ col: 'usuarios' }, cb, er),
    auditoria: () => banco.buscar({ col: 'auditoria', order: ['em', 'desc'], limit: 50 }),

    async backup() {
      const recs = await banco.buscar({ col: 'reclamacoes' });
      for (const r of recs) r.eventos = await banco.buscar({ col: `reclamacoes/${r.numero}/eventos`, order: ['em', 'asc'] });
      return { geradoEm: new Date().toISOString(), reclamacoes: recs, config: await banco.ler('config/geral'), usuarios: await banco.buscar({ col: 'usuarios' }), conferencias: await banco.buscar({ col: 'conferencias' }), auditoria: await banco.buscar({ col: 'auditoria' }) };
    }
  };
}
export { TIPOS };
