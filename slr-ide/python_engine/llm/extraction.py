import json
import os
import logging
from llm.client import GeminiClient

logger = logging.getLogger(__name__)

def extract_structured_data(
    client: GeminiClient,
    model_id: str,
    system_instruction: str,
    user_prompt: str,
    response_schema: dict,
    pdf_path: str = None,
    speed_mode: str = 'FLEX',
    previous_interaction_id: str = None,
    temperature: float = 0.0,
    max_output_tokens: int = 2000,
    top_p: float = None,
    top_k: int = None,
    schema_mapping: dict = None,
    thinking_level: str = "none",
    project_id: str = None,
    paper_id: str = None
) -> dict:
    """Executes a generic structured data extraction query, supporting optional PDF uploads."""
    
    file_ref = None
    try:
        pdf_uri = None
        if pdf_path and os.path.exists(pdf_path):
            from llm.pdf_limits import resolve_pdf_for_llm_send
            allowed, resolved_pdf_path, limit_err = resolve_pdf_for_llm_send(project_id, paper_id, pdf_path)
            if not allowed:
                return {
                    "success": False,
                    "error_message": limit_err or f"PDF blocked by configured limits: {pdf_path}"
                }

            logger.info(f"Uploading PDF for extraction: {resolved_pdf_path}")
            file_ref = client.client.files.upload(file=resolved_pdf_path)
            
            # Poll and block until file is ACTIVE
            from llm.client import wait_for_file_active
            wait_for_file_active(client.client, file_ref.name)
            
            pdf_uri = file_ref.uri

        result = client.create_interaction(
            model_id=model_id,
            user_prompt=user_prompt,
            system_instruction=system_instruction,
            response_schema=response_schema,
            speed_mode=speed_mode,
            pdf_file_uri=pdf_uri,
            previous_interaction_id=previous_interaction_id,
            store=True,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            top_p=top_p,
            top_k=top_k,
            thinking_level=thinking_level
        )
        
        if not result["success"]:
            return result

        # Validate structured JSON format
        output_text = result["output_text"].strip()
        try:
            from llm.client import safe_json_loads
            # Parse to ensure it is valid JSON
            parsed = safe_json_loads(output_text)
            result["structured_output"] = output_text
            
            ext_val = parsed.get("extracted_data") if isinstance(parsed, dict) and "extracted_data" in parsed else parsed
            result["extracted_data"] = json.dumps(ext_val) if isinstance(ext_val, (dict, list)) else str(ext_val)
            
            if isinstance(parsed, dict) and "rationale" in parsed:
                result["rationale"] = str(parsed["rationale"])
        except Exception as e:
            logger.warning(f"Structured extraction response is not valid JSON: {e}. Output: {output_text}")
            result["success"] = False
            result["error_message"] = f"JSON Validation Error: {e}"

        return result

    except Exception as e:
        logger.error(f"Error in structured data extraction: {e}")
        return {
            "success": False,
            "error_message": str(e)
        }
        
    finally:
        if file_ref:
            try:
                logger.info(f"Deleting extraction file from Gemini storage: {file_ref.name}")
                client.client.files.delete(name=file_ref.name)
            except Exception as delete_err:
                logger.warning(f"Failed to delete Gemini file {file_ref.name}: {delete_err}")
