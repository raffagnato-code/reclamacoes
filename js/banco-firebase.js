// Ligação com o Firebase (login, banco de dados e IA).
import * as F from './firebase.js';
import { firebaseConfig, chaveRecaptcha } from './config.js';
import { AGORA, Aviso } from './dados.js';

const app = F.initializeApp(firebaseConfig);
if (chaveRecaptcha) F.initializeAppCheck(app, { provider: new F.ReCaptchaEnterpriseProvider(chaveRecaptcha), isTokenAutoRefreshEnabled: true });
const auth = F.getAuth(app), db = F.getFirestore(app); // sem cópia dos dados gravada no aparelho
auth.languageCode = 'pt-BR';

const limpar = s => { const d = { ...s.data({ serverTimestamps: 'estimate' }), id: s.id }; for (const k in d) if (d[k]?.toMillis) d[k] = d[k].toMillis(); return d; };
const preparar = d => { const o = { ...d }; for (const k in o) if (o[k] === AGORA) o[k] = F.serverTimestamp(); return o; };
const montar = q => { const c = []; if (q.where) c.push(F.where(...q.where)); if (q.order) c.push(F.orderBy(...q.order)); if (q.limit) c.push(F.limit(q.limit)); return F.query(F.collection(db, q.col), ...c); };

export const banco = {
  demo: false, temIA: !!chaveRecaptcha,
  aoMudarLogin: cb => F.onAuthStateChanged(auth, u => cb(u && { uid: u.uid, email: u.email })),
  entrar: (e, s) => F.signInWithEmailAndPassword(auth, e, s),
  sair: () => F.signOut(auth),
  enviarRedefinicao: e => F.sendPasswordResetEmail(auth, e),
  // Usa uma segunda conexão para não derrubar o login da diretoria. A senha
  // provisória é aleatória e ninguém a vê; a pessoa cria a dela pelo link.
  async criarLogin(email) {
    const b = F.initializeApp(firebaseConfig, 'cadastro-' + Date.now()), a = F.getAuth(b);
    try {
      const s = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('') + 'aA1!';
      return (await F.createUserWithEmailAndPassword(a, email, s)).user.uid;
    } finally { await F.signOut(a).catch(() => {}); await F.deleteApp(b); }
  },
  async ler(path) { const s = await F.getDoc(F.doc(db, path)); return s.exists() ? limpar(s) : null; },
  async buscar(q) { return (await F.getDocs(montar(q))).docs.map(limpar); },
  ouvir: (q, cb, er) => F.onSnapshot(montar(q), s => cb(s.docs.map(limpar)), er),
  ouvirDoc: (p, cb, er) => F.onSnapshot(F.doc(db, p), s => cb(s.exists() ? limpar(s) : null), er),
  async gravar(ops) {
    await F.runTransaction(db, async t => {
      for (const o of ops) if (o.novo || o.base !== undefined || o.versao !== undefined) {
        const s = await t.get(F.doc(db, o.path));
        if (o.novo && s.exists()) throw new Aviso('Esta reclamação já está cadastrada.');
        if (o.base !== undefined && s.data()?.ultimoEvento !== o.base) throw new Aviso('Outra pessoa acabou de atualizar esta reclamação. Confira a ficha e tente de novo.');
        if (o.versao !== undefined && s.data()?.atualizadaEm !== o.versao) throw new Aviso('Chegou uma novidade agora mesmo. Confira de novo.');
      }
      for (const o of ops) o.op === 'delete' ? t.delete(F.doc(db, o.path)) : t[o.op](F.doc(db, o.path), preparar(o.data));
    });
  },
  async gerar(modelo, instrucao, texto) {
    const ia = F.getAI(app, { backend: new F.GoogleAIBackend() });
    const m = F.getGenerativeModel(ia, { model: modelo, systemInstruction: instrucao });
    return (await m.generateContent(texto)).response.text();
  }
};
