import { Dialog } from '@angular/cdk/dialog';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { ConfirmDialog, ConfirmDialogData } from '../components/confirm-dialog/confirm-dialog';

@Injectable({ providedIn: 'root' })
export class ConfirmService {
    private readonly dialog = inject(Dialog);

    /** Emite true si el usuario confirmó y la acción salió bien; false si canceló. */
    confirm(data: ConfirmDialogData) {
        return this.dialog
            .open<boolean, ConfirmDialogData>(ConfirmDialog, { data, autoFocus: 'dialog' })
            .closed.pipe(map(ok => ok === true));
    }
}