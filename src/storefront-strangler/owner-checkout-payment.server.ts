/* eslint-disable prettier/prettier -- Stage-only checkout payment binding; no D1 fallback on owner refusal. */
import {ownerCommerceCertified} from "./owner-commerce-certification";
import type {CoveEnv} from "../features/fore/api.server";
import {ApiError} from "../features/fore/service";
import {dispatchCanonicalOwnerCommand} from "./canonical-owner-command-gateway";
export async function attachStageOwnerCheckoutPayment(env:CoveEnv,input:{
  orderId:string;userId:string;paymentIntentId:string;customerId:string
}){
  if(env.COVE_LEGAL_CONSUMER_STAGE_ENABLED!=="1"||
    !ownerCommerceCertified(env)||
    !/^[a-f0-9]{64}$/.test(env.COVE_RIGHTS_OWNER_SECRET||"")||
    !env.LEGAL_AUTHORITY?.getByName)
    throw new ApiError(503,"Checkout payment owner is not certified.");
  try{
    return await dispatchCanonicalOwnerCommand(
      env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1"),
      env.COVE_RIGHTS_OWNER_SECRET!,"commerce.attach-payment-intent",input
    );
  }catch{
    throw new ApiError(503,"Checkout payment identity was not acknowledged by its canonical owner.");
  }
}
