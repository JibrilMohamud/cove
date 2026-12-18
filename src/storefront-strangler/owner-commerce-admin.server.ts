/* eslint-disable prettier/prettier -- Independent staff ACL and financial mutation occur inside the QA legal owner. */
import {ownerCommerceCertified} from "./owner-commerce-certification";
import type {CoveEnv} from "../features/fore/api.server";
import {ApiError} from "../features/fore/service";
import {dispatchCanonicalOwnerCommand} from "./canonical-owner-command-gateway";
export async function executeStageOwnerMonetaryAdmin(env:CoveEnv,command:{
  action:"promo"|"gift-card"|"store-credit";
  operationId:string;
  actor:{userId:string;authProvider:string;authSubject:string;aal:"aal1"|"aal2"};
  payload:Record<string,unknown>
}):Promise<Record<string,unknown>>{
  if(env.COVE_LEGAL_CONSUMER_STAGE_ENABLED!=="1"||
     !ownerCommerceCertified(env)||
     !/^[a-f0-9]{64}$/.test(env.COVE_RIGHTS_OWNER_SECRET||"")||
     !env.LEGAL_AUTHORITY?.getByName)
    throw new ApiError(503,"Monetary commerce administrator owner is unavailable.");
  try{
    return await dispatchCanonicalOwnerCommand(
      env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1"),
      env.COVE_RIGHTS_OWNER_SECRET!,"commerce.admin-monetary",command
    );
  }catch{
    throw new ApiError(503,"The commerce owner rejected or could not confirm the financial operation.");
  }
}
