/* eslint-disable prettier/prettier -- Owner-confirmed staged Stripe status transitions, never raw D1 fallback. */
import {ownerCommerceCertified} from "./owner-commerce-certification";
import type {CoveEnv} from "../features/fore/api.server";
import {ApiError} from "../features/fore/service";
import {dispatchCanonicalOwnerCommand} from "./canonical-owner-command-gateway";

type Status="processing"|"authorized"|"payment_failed"|"canceled";
export async function updateStageOwnerPaymentState(env:CoveEnv,command:{
  orderId:string;paymentIntentId:string;state:Status;failureCode:string|null;
}){
  if(env.COVE_LEGAL_CONSUMER_STAGE_ENABLED!=="1"||
     !ownerCommerceCertified(env)||
     !/^[a-f0-9]{64}$/.test(env.COVE_RIGHTS_OWNER_SECRET||"")||
     !env.LEGAL_AUTHORITY?.getByName)
    throw new ApiError(503,"Stripe payment-state owner is not certified.");
  try{
    return await dispatchCanonicalOwnerCommand(
      env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1"),
      env.COVE_RIGHTS_OWNER_SECRET!,"commerce.update-payment-state",command
    ) as {schema:string;state:Status;applied:boolean;orderId:string;paymentIntentId:string};
  }catch{
    throw new ApiError(503,"Stripe payment-state owner did not acknowledge canonical transition.");
  }
}
