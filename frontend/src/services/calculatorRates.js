import { calculatorRatesAPI } from './api';
import { keepCalculatorRates, localCalculatorRates, ratesForServer, ratesFromServer } from '@/utils/printingCostEngine';

/** The rates saved for everyone. Until there are any, or without a connection, the ones in this browser. */
export async function loadCalculatorRates() {
  try {
    const { data } = await calculatorRatesAPI.get();
    if (data?.paper) {
      const values = ratesFromServer(data);
      keepCalculatorRates(values);
      return { shared: true, values };
    }
  } catch (err) {
    console.warn('The saved rates could not be read', err);
  }
  return { shared: false, values: localCalculatorRates() };
}

export async function saveCalculatorRates(values) {
  await calculatorRatesAPI.save(ratesForServer(values));
  keepCalculatorRates(values);
}
