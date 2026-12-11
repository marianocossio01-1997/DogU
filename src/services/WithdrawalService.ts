import * as DriverWalletService from './driver_wallet.service.js';

export class WithdrawalService {
  static async updateBankDetails(
    id_driver: number,
    data: {
      bank_name: string;
      cbu_cvu?: string | undefined;
      alias?: string | undefined;
      account_holder_name: string;
      tax_id: string;
    }
  ) {
    return await DriverWalletService.updateBankDetails(id_driver, {
      bank_name: data.bank_name,
      account_holder_name: data.account_holder_name,
      tax_id: data.tax_id,
      ...(data.cbu_cvu !== undefined ? { cbu_cvu: data.cbu_cvu } : {}),
      ...(data.alias !== undefined ? { alias: data.alias } : {}),
    });
  }
  static async requestWithdrawal(
    id_driver: number,
    amount: number,
    notes?: string,
    id_card?: number
  ) {
    return await DriverWalletService.requestWithdrawal({
      id_driver,
      amount,
      ...(notes !== undefined ? { notes } : {}),
      ...(id_card !== undefined ? { id_card } : {}),
    });
  }
  static async getDriverWithdrawals(id_driver: number) {
    return await DriverWalletService.getWithdrawalHistory(id_driver);
  }
}
