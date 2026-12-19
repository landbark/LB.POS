// Thai personal income tax estimate for a sole-proprietor (บุคคลธรรมดา)
// running a trading business — เงินได้ประเภท 40(8). This is an estimate for
// planning purposes only, not a substitute for filing advice.

const BRACKETS = [
  { upTo: 150_000, rate: 0 },
  { upTo: 300_000, rate: 0.05 },
  { upTo: 500_000, rate: 0.10 },
  { upTo: 750_000, rate: 0.15 },
  { upTo: 1_000_000, rate: 0.20 },
  { upTo: 2_000_000, rate: 0.25 },
  { upTo: 5_000_000, rate: 0.30 },
  { upTo: Infinity, rate: 0.35 },
]

function progressiveTax(netTaxableIncome: number): number {
  let tax = 0
  let lower = 0
  for (const bracket of BRACKETS) {
    if (netTaxableIncome <= lower) break
    const taxableInBracket = Math.min(netTaxableIncome, bracket.upTo) - lower
    tax += taxableInBracket * bracket.rate
    lower = bracket.upTo
  }
  return tax
}

export interface TaxCalcInput {
  grossIncome: number
  actualExpenses: number
  deductionMethod: 'flat60' | 'actual'
  personalAllowance: number
  otherDeductions: number
}

export interface TaxCalcResult {
  grossIncome: number
  expenseDeduction: number
  netAfterExpenses: number
  totalDeductions: number
  netTaxableIncome: number
  progressiveTax: number
  minimumTax: number
  minimumTaxApplies: boolean
  estimatedTax: number
}

export function calculateTax(input: TaxCalcInput): TaxCalcResult {
  const { grossIncome, actualExpenses, deductionMethod, personalAllowance, otherDeductions } = input

  const expenseDeduction = deductionMethod === 'flat60'
    ? grossIncome * 0.6
    : Math.min(actualExpenses, grossIncome)

  const netAfterExpenses = Math.max(0, grossIncome - expenseDeduction)
  const totalDeductions = personalAllowance + otherDeductions
  const netTaxableIncome = Math.max(0, netAfterExpenses - totalDeductions)

  const tax = progressiveTax(netTaxableIncome)

  // มาตรา 48(2): if gross assessable income (before expense deduction)
  // exceeds 1,000,000 THB/year, tax due is the higher of the progressive
  // calculation or 0.5% of gross income.
  const minimumTax = grossIncome > 1_000_000 ? grossIncome * 0.005 : 0
  const minimumTaxApplies = minimumTax > tax

  return {
    grossIncome,
    expenseDeduction,
    netAfterExpenses,
    totalDeductions,
    netTaxableIncome,
    progressiveTax: tax,
    minimumTax,
    minimumTaxApplies,
    estimatedTax: Math.max(tax, minimumTax),
  }
}
