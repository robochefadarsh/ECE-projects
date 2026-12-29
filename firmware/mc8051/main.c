/*
 * CHIMERA X — MC8051 Main Controller Architecture Skeleton
 * Target MCU: Nuvoton W78E052D (8051 core, 8KB ISP Flash, 256B RAM, 12T/6T)
 * Toolchain: Keil uVision + Nuvoton ISP-ICP Utility v7.10
 *
 * IMPORTANT NOTICE:
 * Pin assignments for the 8051 I2C PRO-2 trainer board MUST be verified
 * against the physical board schematic/silkscreen BEFORE compiling or flashing.
 * Do NOT assume unverified pins below.
 */

#include <REG52.H>
#include "ultrasonic.h"
#include "lcd.h"
#include "security.h"

/*
 * TODO [VERIFY ON HARDWARE]:
 *   - Confirm crystal frequency (typically 11.0592 MHz -> TH1 = 0xFD for 9600 baud in 12T mode)
 *   - Confirm active-HIGH vs active-LOW buzzer/LED driver pins
 *   - Confirm UART TXD/RXD (P3.1 / P3.0) routing to USB-to-Serial bridge (CH340/CP2102)
 */

void uart_init_placeholder(void) {
    /*
     * Example for 11.0592 MHz, 12T mode, 9600 baud, SMOD=0:
     * TMOD = (TMOD & 0x0F) | 0x20;  // Timer 1 Mode 2 (8-bit auto-reload)
     * TH1  = 0xFD;
     * TL1  = 0xFD;
     * TR1  = 1;
     * SCON = 0x50;                  // Mode 1, 8-bit UART, REN=1
     */
}

void main(void) {
    SecurityState current_state = SEC_SAFE;
    unsigned int distance_cm = 0;
    unsigned char sensor_valid = 0;
    unsigned int event_count = 0;

    /* 1. Initialize verified peripherals once pins are confirmed */
    lcd_init_placeholder();
    ultrasonic_init_placeholder();
    uart_init_placeholder();
    security_init();

    /* 2. Autonomous control loop (must remain functional with PC/camera offline) */
    while (1) {
        sensor_valid = ultrasonic_read_cm_placeholder(&distance_cm);

        if (!sensor_valid) {
            current_state = SEC_SENSOR_ERROR;
            /* Never treat failed echo as 0 cm or confirmed intrusion */
        } else {
            current_state = security_classify(distance_cm, current_state, &event_count);
        }

        lcd_update_placeholder(distance_cm, sensor_valid, current_state);
        security_update_outputs_placeholder(current_state);
        /* Optional UART frame transmit: CX,<dist>,<S|W|D|E>,<alarm>,<evt>,<valid>\r\n */
    }
}
