import { hojeIso } from '../utils/formatos'

// Planilha do Excel (.xlsx) das contribuições, com duas abas:
//   Resumo        -> os mesmos valores dos cartões da tela (o mês inteiro)
//   Contribuições -> uma linha por membro

const MOEDA = '"R$" #,##0.00'
const DATA = 'dd/mm/yyyy'
const CABECALHO = { fontWeight: 'bold', textColor: '#ffffff', backgroundColor: '#1e2835' }

function titulo(texto, align) {
  return { value: texto, ...CABECALHO, ...(align && { align }) }
}

// "AAAA-MM-DD" vira data de verdade no Excel (dá para ordenar e filtrar)
function data(iso) {
  if (!iso) return null
  const [ano, mes, dia] = iso.slice(0, 10).split('-').map(Number)
  return { value: new Date(Date.UTC(ano, mes - 1, dia)), type: Date, format: DATA, align: 'left' }
}

function moeda(valor, estilo) {
  return { value: Number(valor), type: Number, format: MOEDA, ...estilo }
}

// linhas: [{ nome, valor, vencimento, situacao, pagoEm, forma }]
export function montarAbas({ nomeMes, hoje, resumo, linhas, filtro }) {
  const negrito = { fontWeight: 'bold' }
  const linhaResumo = (rotulo, item, estilo) => [
    { value: rotulo, ...estilo },
    { value: item.qtd, type: Number, ...estilo },
    moeda(item.valor, estilo),
  ]

  const abaResumo = [
    [{ value: `Resumo das contribuições - ${nomeMes}`, fontWeight: 'bold', fontSize: 14 }],
    ['Atrasos calculados em', data(hoje)],
    ['Planilha gerada em', data(hojeIso())],
    [],
    [titulo('Situação'), titulo('Quantidade', 'right'), titulo('Valor', 'right')],
    linhaResumo('Recebido', resumo.recebido),
    linhaResumo('A vencer', resumo.pendente),
    linhaResumo('Em atraso', resumo.atrasado),
    linhaResumo('Total previsto', resumo.previsto, negrito),
    [],
    linhaResumo('Canceladas (fora do total)', resumo.cancelado),
  ]
  if (filtro) {
    abaResumo.push([], [`Atenção: a aba Contribuições tem só o que estava filtrado na tela (${filtro}). Este resumo é do mês inteiro.`])
  }

  const abaLista = [
    [titulo('Membro'), titulo('Competência'), titulo('Valor', 'right'), titulo('Vencimento'), titulo('Situação'), titulo('Pago em'), titulo('Forma')],
    ...linhas.map((l) => [l.nome, nomeMes, moeda(l.valor), data(l.vencimento), l.situacao, data(l.pagoEm), l.forma || null]),
  ]

  return [
    { sheet: 'Resumo', data: abaResumo, columns: [{ width: 30 }, { width: 14 }, { width: 18 }] },
    {
      sheet: 'Contribuições',
      data: abaLista,
      columns: [{ width: 34 }, { width: 20 }, { width: 16 }, { width: 14 }, { width: 13 }, { width: 13 }, { width: 11 }],
      stickyRowsCount: 1,
    },
  ]
}

export async function baixarPlanilha(dados, arquivo) {
  // Carrega a biblioteca só na hora de exportar, para não pesar a abertura do site
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  await writeExcelFile(montarAbas(dados)).toFile(arquivo)
}
